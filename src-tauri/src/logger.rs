use crate::types::DiagnosticEntry;
use chrono::Utc;
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

pub struct DiagnosticLogger {
    entries: Mutex<VecDeque<DiagnosticEntry>>,
    app_handle: Mutex<Option<AppHandle>>,
}

impl DiagnosticLogger {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            entries: Mutex::new(VecDeque::with_capacity(1000)),
            app_handle: Mutex::new(None),
        })
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        if let Ok(mut g) = self.app_handle.lock() {
            *g = Some(handle);
        }
    }

    pub fn log(&self, severity: &str, component: &str, message: impl Into<String>) {
        let entry = DiagnosticEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Utc::now().to_rfc3339(),
            severity: severity.to_string(),
            component: component.to_string(),
            message: message.into(),
        };

        if let Ok(mut q) = self.entries.lock() {
            if q.len() >= 1000 {
                q.pop_front();
            }
            q.push_back(entry.clone());
        }

        if let Ok(h) = self.app_handle.lock() {
            if let Some(app) = h.as_ref() {
                let _ = app.emit("diagnostic-log", &entry);
            }
        }
    }

    pub fn info(&self, component: &str, message: impl Into<String>) {
        self.log("INFO", component, message);
    }

    pub fn warn(&self, component: &str, message: impl Into<String>) {
        self.log("WARN", component, message);
    }

    pub fn error(&self, component: &str, message: impl Into<String>) {
        self.log("ERROR", component, message);
    }

    pub fn list(&self) -> Vec<DiagnosticEntry> {
        self.entries
            .lock()
            .map(|q| q.iter().rev().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear(&self) {
        if let Ok(mut q) = self.entries.lock() {
            q.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_and_lists_entries_newest_first() {
        let logger = DiagnosticLogger::new();
        logger.info("Backend", "Started");
        logger.error("API", "Port busy");
        let list = logger.list();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].severity, "ERROR");
        assert_eq!(list[0].component, "API");
        assert_eq!(list[1].severity, "INFO");
        logger.clear();
        assert!(logger.list().is_empty());
    }
}
