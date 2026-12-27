// 구조화 재무제표 제공 이전의 사업보고서 본문에서 당기 요약 손익만 가져온다.
use super::{Annual, Cached, Dart, FIRST_STATEMENT_YEAR, financials::ratio, receipt, text};
use crate::{
    dates,
    error::{Error, Result},
};
use quick_xml::{Reader, events::Event};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
};

impl Dart {
    pub(super) async fn archived_annuals(&self, code: &str) -> Result<Cached<Vec<Annual>>> {
        self.cached(
            code,
            "annual.xml",
            30 * 86400,
            &self.reports,
            async |corp| {
                let rows = self
                    .list(
                        "list.json",
                        &[
                            ("corp_code", &corp),
                            ("bgn_de", "19990101"),
                            ("end_de", &dates::compact(dates::today())),
                            ("pblntf_detail_ty", "A001"),
                            ("last_reprt_at", "Y"),
                            ("page_count", "100"),
                            ("sort", "date"),
                            ("sort_mth", "desc"),
                        ],
                    )
                    .await?;
                let mut reports = BTreeMap::new();
                for row in rows {
                    if let Some(year) = fiscal_year(&text(&row["report_nm"])) {
                        reports.entry(year).or_insert(receipt(&row["rcept_no"])?);
                    }
                }
                let mut result = Vec::new();
                for (year, id) in reports {
                    let bytes = self.request("document.xml", &[("rcept_no", &id)]).await?;
                    let report = tokio::task::spawn_blocking(move || extract(bytes, year, id))
                        .await
                        .map_err(|_| Error::Internal)??;
                    if let Some(report) = report {
                        result.push(report);
                    }
                }
                Ok(result)
            },
        )
        .await
    }
}

fn fiscal_year(title: &str) -> Option<i32> {
    let title = title
        .rsplit_once(']')
        .map_or(title, |(_, name)| name.trim());
    let period = title.strip_prefix("사업보고서 (")?;
    let (year, month) = period.strip_suffix(')')?.split_once('.')?;
    let year = year.parse().ok()?;
    ((1998..FIRST_STATEMENT_YEAR).contains(&year) && (1..=12).contains(&month.parse::<u8>().ok()?))
        .then_some(year)
}

fn extract(bytes: Vec<u8>, year: i32, id: String) -> Result<Option<Annual>> {
    if !bytes.starts_with(b"PK") {
        let response = String::from_utf8_lossy(&bytes);
        let status = response
            .split_once("<status>")
            .and_then(|(_, s)| s.split_once("</status>"))
            .ok_or(Error::InvalidData)?
            .0;
        super::check(status)?;
        return Ok(None);
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| Error::InvalidData)?;
    let name = format!("{id}.xml");
    let Some(index) = zip
        .index_for_name(&name)
        .or_else(|| zip.index_for_name(&format!("/{name}")))
    else {
        return Ok(None);
    };
    let file = zip.by_index(index).map_err(|_| Error::InvalidData)?;
    const MAX: u64 = 32 * 1024 * 1024;
    if file.size() > MAX {
        return Ok(None);
    }
    let mut raw = Vec::new();
    file.take(MAX + 1)
        .read_to_end(&mut raw)
        .map_err(|_| Error::InvalidData)?;
    if raw.len() > MAX as usize {
        return Ok(None);
    }
    // 일부 과거 XML은 UTF-8 선언과 달리 실제 바이트가 CP949다.
    let xml = match std::str::from_utf8(&raw) {
        Ok(s) => std::borrow::Cow::Borrowed(s),
        Err(_) => encoding_rs::EUC_KR.decode_without_bom_handling(&raw).0,
    };
    Ok(summary(&xml, year, id))
}

fn amount(value: &str, unit: f64) -> Option<f64> {
    if !value
        .chars()
        .all(|c| c.is_ascii_digit() || ",.-()△Δ".contains(c))
    {
        return None;
    }
    let value = value.replace(',', "");
    let number = if let Some(loss) = value.strip_prefix('(').and_then(|s| s.strip_suffix(')')) {
        -loss.parse::<f64>().ok()?
    } else if let Some(loss) = value.strip_prefix(['△', 'Δ']) {
        -loss.parse::<f64>().ok()?
    } else {
        value.parse().ok()?
    };
    let converted = number * unit / 1e8;
    converted.is_finite().then_some(converted)
}

// 원문에는 본문 중 닫히지 않은 태그도 있으므로 재무 섹션만 XML로 읽는다.
fn financial_section(xml: &str) -> Option<(&str, &str)> {
    for (index, _) in xml.match_indices("<TITLE") {
        let Some((_, title)) = xml[index..].split_once('>') else {
            break;
        };
        let Some((label, section)) = title.split_once("</TITLE>") else {
            break;
        };
        if label
            .replace(char::is_whitespace, "")
            .ends_with("재무에관한사항")
        {
            return Some((&xml[..index], section));
        }
    }
    None
}

fn cover_term(prefix: &str, year: i32) -> Option<u32> {
    let cover = prefix
        .split('<')
        .filter_map(|part| part.split_once('>'))
        .map(|(_, text)| text)
        .collect::<String>()
        .replace(char::is_whitespace, "")
        .replace("&cr;", "");
    let (before, period) = cover
        .rsplit_once("사업보고서(제")?
        .1
        .split_once("기)사업연도")?;
    if !period
        .chars()
        .take(48)
        .collect::<String>()
        .contains(&year.to_string())
    {
        return None;
    }
    before.parse().ok()
}

fn summary(xml: &str, year: i32, receipt: String) -> Option<Annual> {
    let (prefix, section) = financial_section(xml)?;
    let term = cover_term(prefix, year)?;
    let mut reader = Reader::from_str(section);
    let mut context = String::new();
    let mut row = Vec::<String>::new();
    let mut cell = false;
    let mut current = false;
    let mut sales = None;
    let mut profit = None;
    let mut net = None;
    let mut unit = 0.;
    let mut consolidated = false;
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) => match e.name().as_ref() {
                b"TR" => row.clear(),
                b"TD" | b"TH" | b"TE" => {
                    cell = true;
                    row.push(String::new());
                }
                _ => {}
            },
            Event::Empty(e) if matches!(e.name().as_ref(), b"TD" | b"TH" | b"TE") => {
                row.push(String::new())
            }
            Event::Text(e) => {
                let text = e.decode().ok()?;
                let clean = text.chars().filter(|c| !c.is_whitespace());
                if cell {
                    row.last_mut()?.extend(clean.clone());
                }
                if !current {
                    context.extend(clean);
                }
                if context.len() > 4096 {
                    return None;
                }
            }
            Event::End(e) => match e.name().as_ref() {
                b"SECTION-1" => return None,
                b"TD" | b"TH" | b"TE" => cell = false,
                b"TR" if row.len() >= 2 => {
                    let name = row[0].as_str();
                    let value = &row[1];
                    if !current && matches!(name, "구분" | "과목" | "계정과목") {
                        // 표지의 당기와 첫 열이 일치해야 한다. 다른 회사나 전기의 표는 사용하지 않는다.
                        if !value.starts_with(&format!("제{term}기"))
                            && !value.starts_with(&format!("제{term}(당)기"))
                        {
                            return None;
                        }
                        consolidated = context.contains("요약연결재무정보")
                            || context.contains("연결요약재무정보");
                        if !consolidated && !context.contains("요약재무정보") {
                            return None;
                        }
                        unit = match context.rsplit_once("단위:")?.1.split_once(')')?.0 {
                            "원" => 1.,
                            "천원" => 1e3,
                            "백만원" => 1e6,
                            "억원" => 1e8,
                            _ => return None,
                        };
                        current = true;
                    } else if current {
                        match name {
                            "매출액" | "영업수익" | "매출액(영업수익)" => {
                                sales = amount(value, unit)
                            }
                            "영업이익" | "영업이익(손실)" => profit = amount(value, unit),
                            "당기순이익"
                            | "당기순이익(손실)"
                            | "연결당기순이익"
                            | "연결총당기순이익" => net = amount(value, unit),
                            _ => {}
                        }
                    }
                }
                b"TABLE" if current => break,
                _ => {}
            },
            Event::Eof => return None,
            _ => {}
        }
    }
    sales?;
    Some(Annual {
        equity_basis: None,
        year,
        time: dates::stamp(dates::parse(receipt.get(..8)?).ok()?),
        receipt,
        consolidated,
        sales,
        profit,
        net,
        margin: ratio(profit, sales).map(|v| v * 100.),
        eps: None,
        bps: None,
        dividend: None,
        roe: None,
        details: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const REPORT: &str = r#"<DOCUMENT><P>사업보고서 (제 47 기)</P>
    <P>사업연도 2014.01.01부터 2014.12.31까지</P>
    <TITLE>III. 재무에 관한 사항</TITLE>
    <P>1. 요약재무정보 가. 연결요약재무정보</P>
    <TABLE><TR><TD>(단위 : 백만원)</TD></TR></TABLE>
    <TABLE><TR><TH>구 분</TH><TH>제47기</TH><TH>제46기</TH></TR>
    <TR><TD>매 출 액</TD><TD>65,098,445</TD><TD>61,864,650</TD></TR>
    <TR><TD>영업이익(손실)</TD><TD>(100)</TD></TR>
    <TR><TD>연결총당기순이익</TD><TD/><TD>1,355,180</TD></TR></TABLE>
    <TABLE><TR><TD>매출액</TD><TD>888</TD></TR></TABLE></DOCUMENT>"#;

    fn read(xml: &str) -> Option<Annual> {
        summary(xml, 2014, "20150518000229".into())
    }

    #[test]
    fn only_current_column_and_verified_units() {
        let report = read(REPORT).unwrap();
        assert!(report.consolidated);
        assert_eq!(report.sales, Some(650984.45));
        assert_eq!(report.profit, Some(-1.));
        assert_eq!(report.net, None);
        assert_eq!(report.time, dates::stamp(dates::parse("20150518").unwrap()));
        assert!(report.eps.is_none());
        assert!(read(&REPORT.replace("백만원", "USD")).is_none());
        assert!(read(&REPORT.replace("제47기", "제46기")).is_none());
        assert!(read(&REPORT.replace("2014", "2013")).is_none());
        assert!(read(&REPORT.replace("매 출 액", "매출액증가율")).is_none());
        let standalone = read(
            &REPORT
                .replace("연결요약재무정보", "요약재무정보")
                .replace("백만원", "천원"),
        )
        .unwrap();
        assert!(!standalone.consolidated);
        assert_eq!(standalone.sales, Some(650.98445));
    }

    #[test]
    fn filters_annual_filings_by_fiscal_year() {
        assert_eq!(fiscal_year("[기재정정]사업보고서 (2014.12)"), Some(2014));
        assert_eq!(fiscal_year("사업보고서 (2015.03)"), None);
        assert_eq!(fiscal_year("분기보고서 (2014.09)"), None);
        assert_eq!(fiscal_year("사업보고서 (2014.13)"), None);
    }

    #[test]
    fn reads_only_the_main_document_in_a_legacy_zip() {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        zip.start_file("20150518000229_00760.xml", options).unwrap();
        zip.write_all(b"unrelated attachment").unwrap();
        zip.start_file("/20150518000229.xml", options).unwrap();
        zip.write_all(&encoding_rs::EUC_KR.encode(REPORT).0)
            .unwrap();
        let bytes = zip.finish().unwrap().into_inner();
        let report = extract(bytes, 2014, "20150518000229".into())
            .unwrap()
            .unwrap();
        assert_eq!(report.sales, Some(650984.45));
    }
}
