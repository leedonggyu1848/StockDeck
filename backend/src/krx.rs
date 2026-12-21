//! KRX 일별매매정보. 요청 단위는 종목이 아니라 시장과 기준일이다.
use chrono::NaiveDate;
use serde::Deserialize;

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

#[derive(Deserialize)]
struct Envelope {
    #[serde(rename = "OutBlock_1")]
    rows: Vec<Row>,
}

#[derive(Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
struct Row {
    bas_dd: String,
    isu_cd: String,
    isu_nm: String,
    #[serde(default)]
    sect_tp_nm: Option<String>,
    #[serde(default)]
    fluc_rt: Option<String>,
    tdd_opnprc: String,
    tdd_hgprc: String,
    tdd_lwprc: String,
    tdd_clsprc: String,
    cmpprevdd_prc: String,
    acc_trdvol: String,
    acc_trdval: String,
    mktcap: String,
    list_shrs: String,
}

fn natural(text: &str) -> Result<i64> {
    text.parse::<i64>()
        .ok()
        .filter(|n| *n >= 0)
        .ok_or(Error::InvalidData)
}

fn decode(bytes: &[u8], day: &str, market: &'static str) -> Result<Vec<Quote>> {
    let data: Envelope = serde_json::from_slice(bytes).map_err(|_| Error::InvalidData)?;
    data.rows
        .into_iter()
        .map(|row| {
            if row.bas_dd != day || !valid_code(&row.isu_cd) || row.isu_nm.trim().is_empty() {
                return Err(Error::InvalidData);
            }
            let quote = Quote {
                code: row.isu_cd,
                name: row.isu_nm,
                division: row.sect_tp_nm.filter(|v| !v.trim().is_empty() && v != "-"),
                rate: row
                    .fluc_rt
                    .and_then(|r| r.parse::<f64>().ok())
                    .filter(|r| r.is_finite()),
                market,
                open: natural(&row.tdd_opnprc)?,
                high: natural(&row.tdd_hgprc)?,
                low: natural(&row.tdd_lwprc)?,
                close: natural(&row.tdd_clsprc)?,
                delta: row.cmpprevdd_prc.parse().map_err(|_| Error::InvalidData)?,
                volume: natural(&row.acc_trdvol)?,
                amount: natural(&row.acc_trdval)?,
                cap: natural(&row.mktcap)?,
                shares: natural(&row.list_shrs)?,
            };
            // 거래정지일에는 시가·고가·저가가 모두 0인 응답도 정상이다.
            let range = quote.low..=quote.high;
            if quote.volume > 0
                && (quote.low == 0 || !range.contains(&quote.open) || !range.contains(&quote.close))
            {
                tracing::warn!(day, market, "KRX traded price outside daily range");
                return Err(Error::InvalidData);
            }
            Ok(quote)
        })
        .collect()
}

async fn market(
    provider: &Provider,
    day: &str,
    path: &str,
    name: &'static str,
) -> Result<Vec<Quote>> {
    let bytes = provider
        .get(|client, key| {
            client
                .get(format!("https://data-dbg.krx.co.kr/svc/apis/sto/{path}"))
                .header("AUTH_KEY", key)
                .query(&[("basDd", day)])
        })
        .await?;
    decode(&bytes, day, name)
}

pub async fn quotes(provider: &Provider, date: NaiveDate) -> Result<Vec<Quote>> {
    let day = date.format("%Y%m%d").to_string();
    let (mut kospi, kosdaq) = tokio::try_join!(
        market(provider, &day, "stk_bydd_trd", "KOSPI"),
        market(provider, &day, "ksq_bydd_trd", "KOSDAQ"),
    )?;
    if kospi.is_empty() != kosdaq.is_empty() {
        return Err(Error::InvalidData);
    }
    kospi.extend(kosdaq);
    Ok(kospi)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = r#"{"OutBlock_1":[{"BAS_DD":"20261218","ISU_CD":"0000A0","ISU_NM":"테스트","TDD_OPNPRC":"0","TDD_HGPRC":"0","TDD_LWPRC":"0","TDD_CLSPRC":"1234","CMPPREVDD_PRC":"-1","ACC_TRDVOL":"0","ACC_TRDVAL":"0","MKTCAP":"999999999999999","LIST_SHRS":"54321"}]}"#;
    #[test]
    fn parses_halt_and_signed_delta() {
        let rows = decode(FIXTURE.as_bytes(), "20261218", "KOSDAQ").unwrap();
        assert_eq!(rows[0].delta, -1);
        assert_eq!(rows[0].cap, 999_999_999_999_999);
    }
    #[test]
    fn reads_kosdaq_division_and_exchange_return_without_assuming_an_industry() {
        let mut data: serde_json::Value = serde_json::from_str(FIXTURE).unwrap();
        data["OutBlock_1"][0]["SECT_TP_NM"] = "벤처기업부".into();
        data["OutBlock_1"][0]["FLUC_RT"] = "-0.08".into();
        let row = decode(data.to_string().as_bytes(), "20261218", "KOSDAQ")
            .unwrap()
            .remove(0);
        assert_eq!(row.division.as_deref(), Some("벤처기업부"));
        assert_eq!(row.rate, Some(-0.08));
    }

    #[test]
    fn traded_quotes_require_positive_and_consistent_prices() {
        let mut feed: serde_json::Value = serde_json::from_str(FIXTURE).unwrap();
        let row = &mut feed["OutBlock_1"][0];
        row["ACC_TRDVOL"] = "1".into();
        row["TDD_OPNPRC"] = "1200".into();
        row["TDD_LWPRC"] = "1200".into();
        row["TDD_HGPRC"] = "1234".into();
        let parse =
            |data: &serde_json::Value| decode(data.to_string().as_bytes(), "20261218", "KOSPI");
        assert!(parse(&feed).is_ok());
        for (field, value) in [
            ("TDD_LWPRC", "0"),
            ("TDD_HGPRC", "1200"),
            ("TDD_OPNPRC", "1199"),
            ("TDD_CLSPRC", "1250"),
        ] {
            let mut broken = feed.clone();
            broken["OutBlock_1"][0][field] = value.into();
            assert!(matches!(parse(&broken), Err(Error::InvalidData)));
        }
    }

    #[test]
    fn distinguishes_holidays_from_failures() {
        assert!(
            decode(br#"{"OutBlock_1":[]}"#, "20261218", "KOSPI")
                .unwrap()
                .is_empty()
        );
        assert!(decode(br#"{"error":"invalid"}"#, "20261218", "KOSPI").is_err());
        assert!(decode(FIXTURE.as_bytes(), "20261217", "KOSPI").is_err());
        assert!(
            decode(
                FIXTURE.replace("54321", "-").as_bytes(),
                "20261218",
                "KOSPI"
            )
            .is_err()
        );
    }
}
