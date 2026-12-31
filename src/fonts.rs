//! The names of the fonts on this computer.
use std::{collections::BTreeMap, sync::OnceLock};

pub fn list() -> &'static Vec<String> {
    static ALL: OnceLock<Vec<String>> = OnceLock::new();
    ALL.get_or_init(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        let mut names = BTreeMap::new();
        for f in db.faces() {
            if let Some((n, _)) = f.families.first() {
                // Hidden system fonts, and signs instead of letters.
                if !n.starts_with(['.', '@']) && !["Marlett", "Webdings", "Wingdings", "Wingdings 2", "Wingdings 3", "HoloLens MDL2 Assets", "Segoe MDL2 Assets", "Segoe Fluent Icons", "Symbol"].contains(&n.as_str()) {
                    names.insert(n.to_lowercase(), n.clone());
                }
            }
        }
        names.into_values().collect()
    })
}
