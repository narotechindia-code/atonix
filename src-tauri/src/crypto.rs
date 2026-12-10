use base64::{engine::general_purpose::STANDARD as B64, Engine};

#[cfg(windows)]
use windows::Win32::Foundation::{HLOCAL, LocalFree};
#[cfg(windows)]
use windows::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

pub fn encrypt_secret(plaintext: &str) -> Result<String, String> {
    #[cfg(windows)]
    unsafe {
        let bytes = plaintext.as_bytes();
        let mut in_blob = CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        CryptProtectData(
            &mut in_blob,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
        .map_err(|e| format!("DPAPI encrypt failed: {e}"))?;

        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let encoded = B64.encode(slice);
        let _ = LocalFree(HLOCAL(out_blob.pbData as _));
        Ok(encoded)
    }

    #[cfg(not(windows))]
    {
        Ok(B64.encode(plaintext.as_bytes()))
    }
}

pub fn decrypt_secret(encoded: &str) -> Result<String, String> {
    let raw = B64.decode(encoded).map_err(|e| format!("Base64 decode failed: {e}"))?;

    #[cfg(windows)]
    unsafe {
        let mut in_blob = CRYPT_INTEGER_BLOB {
            cbData: raw.len() as u32,
            pbData: raw.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        CryptUnprotectData(
            &mut in_blob,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
        .map_err(|e| format!("DPAPI decrypt failed: {e}"))?;

        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let text = String::from_utf8_lossy(slice).to_string();
        let _ = LocalFree(HLOCAL(out_blob.pbData as _));
        Ok(text)
    }

    #[cfg(not(windows))]
    {
        Ok(String::from_utf8_lossy(&raw).to_string())
    }
}

pub fn contains_sensitive_secret(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("atonix_")
        || lower.contains("sk-proj-")
        || lower.contains("bearer ")
        || lower.contains("password=")
        || lower.contains("password:")
        || lower.contains("api_key=")
        || lower.contains("secret_key=")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip_encrypts_and_decrypts() {
        let original = "User prefers concise TypeScript examples with strict types.";
        let enc = encrypt_secret(original).unwrap();
        assert_ne!(enc, original);
        let dec = decrypt_secret(&enc).unwrap();
        assert_eq!(dec, original);
    }

    #[test]
    fn detects_sensitive_secrets() {
        assert!(contains_sensitive_secret("Here is my key atonix_123456"));
        assert!(contains_sensitive_secret("password: mysecret"));
        assert!(!contains_sensitive_secret("User prefers dark mode and Rust"));
    }
}
