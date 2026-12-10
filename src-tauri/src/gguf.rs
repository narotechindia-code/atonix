use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

#[derive(Debug, Clone)]
pub struct GgufMetadata {
    pub file_size_bytes: u64,
    pub file_hash: String,
    pub architecture: String,
    pub name: Option<String>,
    pub quantization: String,
    pub parameter_label: String,
    pub context_length: u32,
}

const GGUF_MAGIC: &[u8; 4] = b"GGUF";

fn read_u32_le<R: Read>(r: &mut R) -> Result<u32, String> {
    let mut buf = [0u8; 4];
    r.read_exact(&mut buf).map_err(|e| format!("Failed to read u32: {e}"))?;
    Ok(u32::from_le_bytes(buf))
}

fn read_u64_le<R: Read>(r: &mut R) -> Result<u64, String> {
    let mut buf = [0u8; 8];
    r.read_exact(&mut buf).map_err(|e| format!("Failed to read u64: {e}"))?;
    Ok(u64::from_le_bytes(buf))
}

fn read_gguf_string<R: Read>(r: &mut R) -> Result<String, String> {
    let len = read_u64_le(r)? as usize;
    if len > 16 * 1024 * 1024 {
        return Err("GGUF string length exceeds safety limit".to_string());
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf).map_err(|e| format!("Failed to read string: {e}"))?;
    Ok(String::from_utf8_lossy(&mut buf).to_string())
}

fn skip_bytes<R: Read + Seek>(r: &mut R, n: u64) -> Result<(), String> {
    r.seek(SeekFrom::Current(n as i64))
        .map_err(|e| format!("Failed to seek GGUF metadata: {e}"))?;
    Ok(())
}

fn skip_gguf_value<R: Read + Seek>(r: &mut R, vtype: u32) -> Result<(), String> {
    match vtype {
        0 | 1 | 7 => skip_bytes(r, 1), // u8, i8, bool
        2 | 3 => skip_bytes(r, 2),     // u16, i16
        4 | 5 | 6 => skip_bytes(r, 4), // u32, i32, f32
        8 => {
            let _ = read_gguf_string(r)?;
            Ok(())
        }
        9 => {
            let elem_type = read_u32_le(r)?;
            let count = read_u64_le(r)?;
            if count > 2_000_000 {
                return Err("GGUF array count exceeds safety limit".to_string());
            }
            for _ in 0..count {
                skip_gguf_value(r, elem_type)?;
            }
            Ok(())
        }
        10 | 11 | 12 => skip_bytes(r, 8), // u64, i64, f64
        _ => Err(format!("Unsupported GGUF value type: {vtype}")),
    }
}

fn map_file_type_to_quant(ft: u32) -> &'static str {
    match ft {
        0 => "F32",
        1 => "F16",
        2 => "Q4_0",
        3 => "Q4_1",
        7 => "Q8_0",
        8 => "Q5_0",
        9 => "Q5_1",
        10 => "Q2_K",
        11 => "Q3_K_S",
        12 => "Q3_K_M",
        13 => "Q3_K_L",
        14 => "Q4_K_S",
        15 => "Q4_K_M",
        16 => "Q5_K_S",
        17 => "Q5_K_M",
        18 => "Q6_K",
        19 => "IQ2_XXS",
        20 => "IQ2_XS",
        21 => "IQ3_XXS",
        22 => "IQ1_S",
        23 => "IQ4_NL",
        24 => "IQ3_S",
        25 => "IQ2_S",
        26 => "IQ4_XS",
        _ => "GGUF",
    }
}

fn infer_quant_from_filename(name: &str) -> Option<String> {
    let upper = name.to_uppercase();
    for q in [
        "Q4_K_M", "Q4_K_S", "Q5_K_M", "Q5_K_S", "Q6_K", "Q8_0", "Q3_K_M", "Q3_K_S", "Q3_K_L",
        "Q2_K", "Q4_0", "Q5_0", "IQ4_XS", "IQ4_NL", "IQ3_M", "IQ2_XS", "F16", "BF16", "F32",
    ] {
        if upper.contains(q) {
            return Some(q.to_string());
        }
    }
    None
}

fn infer_param_label_from_name(name: &str, file_size_bytes: u64) -> String {
    let upper = name.to_uppercase();
    for token in upper.split(|c: char| !c.is_alphanumeric() && c != '.') {
        if token.ends_with('B') && token.len() >= 2 && token[..token.len() - 1].chars().all(|c| c.is_ascii_digit() || c == '.') {
            return token.to_string();
        }
    }
    let gb = file_size_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    format!("{gb:.1} GB")
}

pub fn compute_fast_fingerprint(path: &Path) -> Result<(u64, String), String> {
    let mut f = File::open(path).map_err(|e| format!("Cannot open GGUF file: {e}"))?;
    let size = f.metadata().map_err(|e| format!("Cannot stat file: {e}"))?.len();
    let mut hasher = Sha256::new();
    hasher.update(size.to_le_bytes());

    let chunk_size = 64 * 1024;
    let mut buf = vec![0u8; chunk_size];
    let n = f.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
    hasher.update(&buf[..n]);

    if size > chunk_size as u64 {
        f.seek(SeekFrom::End(-(chunk_size as i64))).map_err(|e| format!("Seek error: {e}"))?;
        let n2 = f.read(&mut buf).map_err(|e| format!("Read tail error: {e}"))?;
        hasher.update(&buf[..n2]);
    }

    Ok((size, hex::encode(hasher.finalize())))
}

pub fn parse_gguf_file(path: &Path) -> Result<GgufMetadata, String> {
    if !path.exists() {
        return Err("File does not exist".to_string());
    }
    let (file_size_bytes, file_hash) = compute_fast_fingerprint(path)?;
    let file = File::open(path).map_err(|e| format!("Unable to open GGUF file: {e}"))?;
    let mut reader = BufReader::new(file);
    parse_gguf_reader(
        &mut reader,
        path.file_name().and_then(|s| s.to_str()).unwrap_or("model.gguf"),
        file_size_bytes,
        file_hash,
    )
}

pub fn parse_gguf_reader<R: Read + Seek>(
    reader: &mut R,
    file_name: &str,
    file_size_bytes: u64,
    file_hash: String,
) -> Result<GgufMetadata, String> {
    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic).map_err(|e| format!("Failed to read GGUF magic: {e}"))?;
    if &magic != GGUF_MAGIC {
        return Err("Invalid GGUF file: missing GGUF magic header".to_string());
    }

    let version = read_u32_le(reader)?;
    if !(2..=3).contains(&version) {
        return Err(format!("Unsupported GGUF version: {version}"));
    }

    let _tensor_count = read_u64_le(reader)?;
    let kv_count = read_u64_le(reader)?;

    let mut architecture = "unknown".to_string();
    let mut name: Option<String> = None;
    let mut quantization: Option<String> = None;
    let mut size_label: Option<String> = None;
    let mut context_length: u32 = 4096;

    let max_kv = kv_count.min(2048);
    for _ in 0..max_kv {
        let key = read_gguf_string(reader)?;
        let vtype = read_u32_le(reader)?;

        if key == "general.architecture" && vtype == 8 {
            architecture = read_gguf_string(reader)?;
        } else if key == "general.name" && vtype == 8 {
            name = Some(read_gguf_string(reader)?);
        } else if key == "general.size_label" && vtype == 8 {
            size_label = Some(read_gguf_string(reader)?);
        } else if key == "general.file_type" && vtype == 4 {
            let ft = read_u32_le(reader)?;
            quantization = Some(map_file_type_to_quant(ft).to_string());
        } else if key.ends_with(".context_length") && vtype == 4 {
            context_length = read_u32_le(reader)?;
        } else {
            skip_gguf_value(reader, vtype)?;
        }
    }

    let quant_final = quantization
        .or_else(|| infer_quant_from_filename(file_name))
        .unwrap_or_else(|| "GGUF".to_string());

    let param_final = size_label.unwrap_or_else(|| infer_param_label_from_name(file_name, file_size_bytes));

    Ok(GgufMetadata {
        file_size_bytes,
        file_hash,
        architecture,
        name,
        quantization: quant_final,
        parameter_label: param_final,
        context_length,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn build_synthetic_gguf() -> Vec<u8> {
        let mut buf = Vec::new();
        buf.extend_from_slice(b"GGUF");
        buf.extend_from_slice(&3u32.to_le_bytes()); // version 3
        buf.extend_from_slice(&10u64.to_le_bytes()); // tensor count
        buf.extend_from_slice(&4u64.to_le_bytes()); // kv count

        let write_kv_str = |b: &mut Vec<u8>, k: &str, v: &str| {
            b.extend_from_slice(&(k.len() as u64).to_le_bytes());
            b.extend_from_slice(k.as_bytes());
            b.extend_from_slice(&8u32.to_le_bytes());
            b.extend_from_slice(&(v.len() as u64).to_le_bytes());
            b.extend_from_slice(v.as_bytes());
        };
        let write_kv_u32 = |b: &mut Vec<u8>, k: &str, v: u32| {
            b.extend_from_slice(&(k.len() as u64).to_le_bytes());
            b.extend_from_slice(k.as_bytes());
            b.extend_from_slice(&4u32.to_le_bytes());
            b.extend_from_slice(&v.to_le_bytes());
        };

        write_kv_str(&mut buf, "general.architecture", "qwen2");
        write_kv_str(&mut buf, "general.name", "Qwen2.5-Coder-7B");
        write_kv_u32(&mut buf, "general.file_type", 15); // Q4_K_M
        write_kv_u32(&mut buf, "qwen2.context_length", 32768);
        buf
    }

    #[test]
    fn parses_valid_gguf_metadata() {
        let data = build_synthetic_gguf();
        let mut cursor = Cursor::new(data);
        let meta = parse_gguf_reader(&mut cursor, "qwen2.5-coder-7b-q4_k_m.gguf", 4_500_000_000, "abc".into()).unwrap();
        assert_eq!(meta.architecture, "qwen2");
        assert_eq!(meta.name.as_deref(), Some("Qwen2.5-Coder-7B"));
        assert_eq!(meta.quantization, "Q4_K_M");
        assert_eq!(meta.context_length, 32768);
    }

    #[test]
    fn rejects_invalid_magic() {
        let mut cursor = Cursor::new(b"NOT_A_GGUF_FILE".to_vec());
        let err = parse_gguf_reader(&mut cursor, "bad.gguf", 15, "xyz".into()).unwrap_err();
        assert!(err.contains("missing GGUF magic"));
    }
}
