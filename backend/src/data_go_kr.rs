//! 공공데이터포털 금융위원회_주식시세정보 V3. 기준일별로 전 시장을 함께 조회한다.
use serde::Deserialize;
use time::Date;

use crate::{
    db::valid_code,
    error::{Error, Result},
    net::Provider,
};

#[derive(Debug)]
pub struct Quote {
    pub code: String,
    pub name: String,
    pub division: Option<String>,
    pub rate: Option<f64>,
    pub market: &'static str,
    pub open: i64,
    pub high: i64,
    pub low: i64,
    pub close: i64,
    pub delta: i64,
    pub volume: i64,
    pub amount: i64,
    pub cap: i64,
    pub shares: i64,
}

pub const FIRST_DAY: Date = time::macros::date!(2020 - 01 - 02);
const ENDPOINT: &str =
    "https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3";

#[derive(Deserialize)]
struct Response {
    header: Header,
    body: Option<Page>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    result_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    page_no: usize,
    num_of_rows: usize,
    total_count: usize,
    #[serde(default)]
    items: Items,
}

#[derive(Default, Deserialize)]
struct Items {
    #[serde(default)]
    item: Vec<Row>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    bas_dt: String,
    srtn_cd: String,
    itms_nm: String,
    mrkt_ctg: String,
    flt_rt: Option<String>,
    mkp: i64,
    hipr: i64,
    lopr: i64,
    clpr: i64,
    vs: i64,
    trqu: i64,
    tr_prc: i64,
    mrkt_tot_amt: i64,
    lstg_st_cnt: i64,
}

impl Row {
    fn quote(self) -> Result<Option<Quote>> {
        let market = match self.mrkt_ctg.as_str() {
            "KOSPI" => "KOSPI",
            "KOSDAQ" => "KOSDAQ",
            "KONEX" => return Ok(None),
            _ => return Err(Error::InvalidData),
        };
        let quote = Quote {
            code: self.srtn_cd,
            name: self.itms_nm,
            division: None,
            rate: self
                .flt_rt
                .and_then(|r| r.parse::<f64>().ok())
                .filter(|r| r.is_finite()),
            market,
            open: self.mkp,
            high: self.hipr,
            low: self.lopr,
            close: self.clpr,
            delta: self.vs,
            volume: self.trqu,
            amount: self.tr_prc,
            cap: self.mrkt_tot_amt,
            shares: self.lstg_st_cnt,
        };
        if quote.name.trim().is_empty()
            || [
                quote.open,
                quote.high,
                quote.low,
                quote.close,
                quote.volume,
                quote.amount,
                quote.cap,
                quote.shares,
            ]
            .iter()
            .any(|&v| v < 0)
        {
            return Err(Error::InvalidData);
        }
        // 2025-03-21 145210처럼 거래량과 종가가 있어도 시·고·저가가 모두
        // 0인 원본이 있다. 목록에는 남기고 일봉·패턴에는 사용하지 않는다.
        let no_range = quote.open == 0 && quote.high == 0 && quote.low == 0 && quote.close > 0;
        let range = quote.low..=quote.high;
        if quote.volume > 0
            && !no_range
            && (quote.low == 0 || !range.contains(&quote.open) || !range.contains(&quote.close))
        {
            return Err(Error::InvalidData);
        }
        Ok(Some(quote))
    }
}

fn request(client: &reqwest::Client, key: &str, day: &str, page: usize) -> reqwest::RequestBuilder {
    // 포털에서 복사한 URL 인코딩 값은 한 번만 풀고, 원문에 있는 '+'는 그대로 둔다.
    // 요청 전체를 조립할 때 reqwest가 인증키를 하나의 쿼리 값으로 인코딩한다.
    let decoded = percent_encoding::percent_decode_str(key)
        .decode_utf8()
        .unwrap_or_else(|_| key.into());
    client.get(ENDPOINT).query(&[
        ("serviceKey", decoded.as_ref()),
        ("resultType", "xml"),
        ("basDt", day),
        ("numOfRows", "10000"),
        ("pageNo", &page.to_string()),
    ])
}

async fn collect_day<F: Future<Output = Result<Vec<u8>>>>(
    day: &str,
    fetch: impl Fn(usize) -> F,
) -> Result<Vec<Quote>> {
    let mut quotes = Vec::new();
    let mut codes = std::collections::HashSet::new();
    let mut counts = None;
    for number in 1.. {
        let bytes = fetch(number).await?;
        let response: Response =
            quick_xml::de::from_reader(bytes.as_slice()).map_err(|_| Error::InvalidData)?;
        match response.header.result_code.as_str() {
            "00" => (),
            "20" | "30" | "31" => return Err(Error::Unauthorized),
            "22" | "23" => return Err(Error::Limited),
            _ => return Err(Error::InvalidData),
        }
        let page = response.body.ok_or(Error::InvalidData)?;
        let total = page.total_count;
        let size = page.num_of_rows;
        if page.page_no != number
            || size == 0
            || counts.is_some_and(|previous| previous != (total, size))
            || page.items.item.len() != size.min(total - codes.len())
        {
            return Err(Error::InvalidData);
        }
        counts = Some((total, size));
        // 페이지 전체 건수에는 앱에서 표시하지 않는 코넥스도 포함된다.
        for row in page.items.item {
            if row.bas_dt != day || !valid_code(&row.srtn_cd) || !codes.insert(row.srtn_cd.clone())
            {
                return Err(Error::InvalidData);
            }
            if let Some(quote) = row.quote()? {
                quotes.push(quote);
            }
        }
        if codes.len() == total {
            break;
        }
    }
    if !codes.is_empty()
        && !(quotes.iter().any(|q| q.market == "KOSPI")
            && quotes.iter().any(|q| q.market == "KOSDAQ"))
    {
        return Err(Error::InvalidData);
    }
    Ok(quotes)
}

pub async fn quotes(provider: &Provider, date: Date) -> Result<Vec<Quote>> {
    let day = crate::dates::compact(date);
    collect_day(&day, |page| {
        let day = &day;
        provider.get(move |client, key| request(client, key, day, page))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: &str = "20260611";
    const STOCK: &str = "<item><basDt>20260611</basDt><srtnCd>900290</srtnCd>
        <itmsNm>GRT</itmsNm><mrktCtg>KOSDAQ</mrktCtg><clpr>3185</clpr>
        <vs>15</vs><fltRt>.47</fltRt><mkp>3170</mkp><hipr>3205</hipr><lopr>3015</lopr>
        <trqu>493925</trqu><trPrc>1533304201</trPrc><lstgStCnt>81800000</lstgStCnt>
        <mrktTotAmt>260533000000</mrktTotAmt></item>";
    const HALT: &str = "<item><basDt>20260611</basDt><srtnCd>0000A0</srtnCd>
        <itmsNm>테스트</itmsNm><mrktCtg>KOSPI</mrktCtg><clpr>1234</clpr>
        <vs>-1</vs><mkp>0</mkp><hipr>0</hipr><lopr>0</lopr>
        <trqu>0</trqu><trPrc>0</trPrc><lstgStCnt>54321</lstgStCnt>
        <mrktTotAmt>999999999999999</mrktTotAmt></item>";

    fn page(number: usize, total: usize, rows: &str) -> Vec<u8> {
        format!(
            "<response><header><resultCode>00</resultCode></header><body>
            <numOfRows>2</numOfRows><pageNo>{number}</pageNo><totalCount>{total}</totalCount>
            <items>{rows}</items></body></response>"
        )
        .into_bytes()
    }

    #[test]
    fn encodes_service_key_once_and_selects_one_date() {
        let req = request(&reqwest::Client::new(), "a+b/c==", DAY, 2)
            .build()
            .unwrap();
        assert_eq!(
            req.url().query().unwrap(),
            "serviceKey=a%2Bb%2Fc%3D%3D&resultType=xml&basDt=20260611&numOfRows=10000&pageNo=2"
        );
    }

    #[test]
    fn accepts_encoded_keys_without_splitting_query_parameters() {
        let client = reqwest::Client::new();
        for (copied, expected) in [
            ("a%2Bb%2fc%3D%3d", "a+b/c=="),
            ("ab+c%2F==", "ab+c/=="),
            ("a%26pageNo%3D5%23b", "a&pageNo=5#b"),
            ("abc%252B", "abc%2B"),
        ] {
            let req = request(&client, copied, DAY, 1).build().unwrap();
            let query = req
                .url()
                .query_pairs()
                .collect::<std::collections::HashMap<_, _>>();
            assert_eq!(query["serviceKey"], expected);
            assert_eq!(query["pageNo"], "1");
            assert_eq!(req.url().query_pairs().count(), 5);
        }
    }

    #[tokio::test]
    async fn combines_pages_and_excludes_konex() {
        let other = STOCK.replace("KOSDAQ", "KONEX").replace("900290", "001234");
        let rows = collect_day(DAY, async |n| {
            Ok(match n {
                1 => page(1, 3, &format!("{STOCK}{other}")),
                2 => page(2, 3, HALT),
                _ => panic!("unexpected page"),
            })
        })
        .await
        .unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].market, "KOSDAQ");
        assert_eq!(rows[0].rate, Some(0.47));
        assert_eq!(rows[0].amount, 1_533_304_201);
        assert_eq!(rows[0].shares, 81_800_000);
        assert_eq!(rows[1].code, "0000A0");
        assert_eq!(rows[1].delta, -1);
        assert_eq!(rows[1].cap, 999_999_999_999_999);
        assert_eq!(rows[1].division, None);
    }

    #[tokio::test]
    async fn keeps_volume_and_close_without_fabricating_a_range() {
        let missing = HALT
            .replace("<trqu>0", "<trqu>1015")
            .replace("<trPrc>0", "<trPrc>1252510");
        let rows = collect_day(DAY, async |_| Ok(page(1, 2, &format!("{STOCK}{missing}"))))
            .await
            .unwrap();
        let q = &rows[1];
        assert_eq!((q.open, q.high, q.low), (0, 0, 0));
        assert_eq!((q.close, q.volume, q.amount), (1234, 1015, 1_252_510));
        for invalid in [
            missing.replace("<clpr>1234", "<clpr>0"),
            missing.replace("<hipr>0", "<hipr>1234"),
        ] {
            assert!(
                collect_day(DAY, async |_| Ok(page(1, 2, &format!("{STOCK}{invalid}"))))
                    .await
                    .is_err()
            );
        }
    }

    #[tokio::test]
    async fn rejects_incomplete_or_inconsistent_sessions() {
        let both = format!("{STOCK}{HALT}");
        for data in [
            page(1, 1, STOCK),
            page(2, 2, &both),
            page(1, 2, STOCK),
            page(1, 2, &both.replace("0000A0", "900290")),
            page(1, 2, &both.replace(DAY, "20260610")),
            page(1, 2, &both.replace("3015", "0")),
            page(1, 2, &both.replace("3205", "3184")),
            page(1, 2, &both.replace("3170", "3000")),
            page(1, 2, &both.replace("54321", "-1")),
            page(1, 2, &both.replace("54321", "-")),
        ] {
            assert!(matches!(
                collect_day(DAY, async |_| Ok(data.clone())).await,
                Err(Error::InvalidData)
            ));
        }
        assert!(
            collect_day(DAY, async |n| Ok(if n == 1 {
                page(1, 3, &both)
            } else {
                page(2, 4, &both)
            }))
            .await
            .is_err()
        );
    }

    #[tokio::test]
    async fn only_successful_empty_pages_are_holidays() {
        assert!(
            collect_day(DAY, async |_| Ok(page(1, 0, "")))
                .await
                .unwrap()
                .is_empty()
        );
        for code in ["22", "30", "99"] {
            let result =
                collect_day(DAY, async |_| {
                    Ok(format!(
                        "<response><header><resultCode>{code}</resultCode></header></response>"
                    )
                    .into_bytes())
                })
                .await;
            assert!(matches!(
                (code, result),
                ("22", Err(Error::Limited))
                    | ("30", Err(Error::Unauthorized))
                    | ("99", Err(Error::InvalidData))
            ));
        }
    }
}
