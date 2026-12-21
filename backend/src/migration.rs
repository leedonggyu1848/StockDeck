// Legacy SQLite files are read only, inside a single snapshot.
use crate::error::{Error, Result};
use postgres::Transaction;
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use std::{io::Write, path::Path};

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        tracing::error!(code=?e.sqlite_error_code(),"legacy database read failed");
        Error::Storage
    }
}

pub fn import(tx: &mut Transaction<'_>, path: &Path) -> Result<()> {
    if tx
        .query_opt("SELECT 1 FROM migrations WHERE name='sqlite-v1'", &[])?
        .is_some()
    {
        return Ok(());
    }
    if path.try_exists().map_err(|_| Error::Storage)? {
        let src = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        src.execute_batch("BEGIN")?;
        for table in [
            "sessions",
            "prices",
            "cache",
            "market_returns",
            "toss_sessions",
            "krx_listing_info",
        ] {
            let present: bool = src.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)",
                [table],
                |r| r.get(0),
            )?;
            if !present {
                if matches!(table, "prices" | "sessions") {
                    return Err(Error::Storage);
                }
                continue;
            }
            let mut stmt = src.prepare(&format!("SELECT * FROM {table}"))?;
            let columns = stmt.column_names();
            let expected = tx.prepare(&format!("SELECT * FROM {table}"))?;
            if !columns
                .iter()
                .copied()
                .eq(expected.columns().iter().map(|c| c.name()))
            {
                return Err(Error::Storage);
            }
            let mut out = tx.copy_in(&format!("COPY {table} FROM STDIN"))?;
            let width = stmt.column_count();
            let mut rows = stmt.query([])?;
            let mut buf = String::new();
            let mut count = 0;
            while let Some(row) = rows.next()? {
                use std::fmt::Write as _;
                buf.clear();
                for i in 0..width {
                    if i > 0 {
                        buf.push('\t')
                    }
                    match row.get_ref(i)? {
                        ValueRef::Null => buf.push_str(r"\N"),
                        ValueRef::Integer(n) => write!(buf, "{n}").unwrap(),
                        ValueRef::Real(n) => write!(buf, "{n}").unwrap(),
                        ValueRef::Text(s) => {
                            for ch in std::str::from_utf8(s).map_err(|_| Error::Storage)?.chars() {
                                match ch {
                                    '\\' => buf.push_str(r"\\"),
                                    '\t' => buf.push_str(r"\t"),
                                    '\n' => buf.push_str(r"\n"),
                                    '\r' => buf.push_str(r"\r"),
                                    _ => buf.push(ch),
                                }
                            }
                        }
                        ValueRef::Blob(_) => return Err(Error::Storage),
                    }
                }
                buf.push('\n');
                out.write_all(buf.as_bytes()).map_err(|_| Error::Storage)?;
                count += 1;
            }
            if out.finish()? != count {
                return Err(Error::Storage);
            }
            tracing::info!(table, count, "imported SQLite rows");
        }
    }
    tx.batch_execute(
        "INSERT INTO symbols SELECT DISTINCT code FROM prices ON CONFLICT DO NOTHING;
        INSERT INTO migrations VALUES ('sqlite-v1')",
    )?;
    Ok(())
}
