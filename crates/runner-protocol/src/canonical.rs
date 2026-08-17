use serde::Serialize;
use serde_json::Value;

use crate::error::{ProtocolError, Result};

/// RFC 8785-style canonical JSON: object keys sorted, no insignificant whitespace.
pub fn canonicalize_value(value: &Value) -> Result<String> {
    let mut out = String::new();
    write_canonical(value, &mut out)?;
    Ok(out)
}

pub fn canonicalize<T: Serialize>(value: &T) -> Result<String> {
    let json = serde_json::to_value(value)?;
    canonicalize_value(&json)
}

pub fn canonicalize_bytes<T: Serialize>(value: &T) -> Result<Vec<u8>> {
    Ok(canonicalize(value)?.into_bytes())
}

fn write_canonical(value: &Value, out: &mut String) -> Result<()> {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(n) => {
            if n.is_f64() && !n.is_i64() && !n.is_u64() {
                return Err(ProtocolError::Canonical(
                    "floating-point numbers are not allowed in canonical protocol JSON".into(),
                ));
            }
            out.push_str(&n.to_string());
        }
        Value::String(s) => {
            let encoded = serde_json::to_string(s)?;
            out.push_str(&encoded);
        }
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_canonical(item, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (i, key) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                let encoded_key = serde_json::to_string(key)?;
                out.push_str(&encoded_key);
                out.push(':');
                write_canonical(&map[*key], out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sorts_object_keys() {
        let value = json!({"b": 1, "a": {"d": 2, "c": 3}});
        assert_eq!(
            canonicalize_value(&value).unwrap(),
            r#"{"a":{"c":3,"d":2},"b":1}"#
        );
    }

    #[test]
    fn rejects_floats() {
        let value = json!({"n": 1.5});
        assert!(canonicalize_value(&value).is_err());
    }
}
