use crate::{
    db::valid_code,
    error::{Error, Result},
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};

pub type Directory = HashMap<String, String>;

#[derive(Deserialize)]
struct Document {
    list: Vec<Company>,
}

#[derive(Deserialize)]
struct Company {
    corp_code: String,
    stock_code: String,
}

fn decode(bytes: &[u8]) -> Result<Directory> {
    let document: Document = quick_xml::de::from_reader(bytes).map_err(|_| Error::InvalidData)?;
    let companies: Directory = document
        .list
        .into_iter()
        .filter_map(|record| {
            let code = record.stock_code.trim();
            let corp = record.corp_code.trim();
            (valid_code(code) && corp.len() == 8 && corp.bytes().all(|n| n.is_ascii_digit()))
                .then(|| (code.to_owned(), corp.to_owned()))
        })
        .collect();
    if companies.is_empty() {
        return Err(Error::InvalidData);
    }
    Ok(companies)
}

pub fn unzip(bytes: Vec<u8>) -> Result<Directory> {
    if !bytes.starts_with(b"PK") {
        let text = String::from_utf8_lossy(&bytes);
        if let Some((_, rest)) = text.split_once("<status>")
            && let Some((status, _)) = rest.split_once("</status>")
        {
            super::check(status)?;
        }
        return Err(Error::InvalidData);
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| Error::InvalidData)?;
    let file = archive.by_index(0).map_err(|_| Error::InvalidData)?;
    const MAX: u64 = 128 * 1024 * 1024;
    if file.size() > MAX {
        return Err(Error::InvalidData);
    }
    let mut xml = Vec::new();
    file.take(MAX + 1)
        .read_to_end(&mut xml)
        .map_err(|_| Error::InvalidData)?;
    if xml.len() > MAX as usize {
        return Err(Error::InvalidData);
    }
    decode(&xml)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ignores_unlisted_and_preserves_leading_zero() {
        let xml =
            br#"<result><list><corp_code>00001234</corp_code><stock_code> </stock_code></list>
        <list><corp_code>00126380</corp_code><stock_code>005930</stock_code></list></result>"#;
        let map = decode(xml).unwrap();
        assert_eq!(map.len(), 1);
        assert_eq!(map["005930"], "00126380");
        assert!(matches!(
            unzip(b"<result><status>020</status></result>".to_vec()),
            Err(Error::Limited)
        ));
    }
}
