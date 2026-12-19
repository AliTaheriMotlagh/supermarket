// The app's own commands. The store's pages come from its server (http://…), a remote origin to the
// app, and Tauri lets a remote page call a command only when a capability allows it by name: each
// command listed here gets an `allow-…` permission, granted in capabilities/default.json. A command
// missing here fails with «Command … not allowed by ACL» (desktop-acl.test.ts keeps the lists equal).
const COMMANDS: &[&str] = &[
    "desktop_info",
    "choose_mode",
    "retry",
    "reset_mode",
    "find_servers",
    "restore_backup",
    "choose_backup_copy_dir",
    "print_url",
    "print_ready",
    "open_window",
    "open_demo_store",
    "update_check",
    "update_install",
    "update_progress",
    "save_download",
    "open_download",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run the Tauri build script");
}
