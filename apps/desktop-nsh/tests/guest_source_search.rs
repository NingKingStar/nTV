use moontv_native::api;
use tokio::runtime::Builder;

#[test]
#[ignore = "Run via the loopback guest source-search fixture"]
fn guest_source_search_is_scoped_and_authenticated_search_is_unchanged() {
    let base = std::env::var("MOONTV_GUEST_FIXTURE_BASE").unwrap();
    assert_eq!(
        url::Url::parse(&base).unwrap().host_str(),
        Some("127.0.0.1")
    );
    assert_eq!(
        option_env!("MOONTV_DESKTOP_GUEST_BASE"),
        Some(base.as_str())
    );
    let scenario = std::env::var("MOONTV_GUEST_FIXTURE_SCENARIO").unwrap();
    let runtime = Builder::new_current_thread().enable_all().build().unwrap();

    match scenario.as_str() {
        "partial" => {
            let result = runtime
                .block_on(api::source_search_scoped_result(
                    &base, "", "source-a", "needle", 1, false,
                ))
                .unwrap();
            assert_eq!(result.page.items.len(), 30);
            assert_eq!(result.page.total, 35);
            assert_eq!(result.page.page_count, 2);
            assert_eq!(result.all_items.as_ref().unwrap().len(), 35);
            assert!(result.notice.contains("读取失败"));
            assert!(
                result
                    .all_items
                    .unwrap()
                    .iter()
                    .all(|item| item.source == "source-a" && item.episodes.is_empty())
            );

            let second_page = runtime
                .block_on(api::source_search_scoped_result(
                    &base, "", "source-a", "needle", 2, false,
                ))
                .unwrap();
            assert_eq!(second_page.page.items.len(), 5);
            assert_eq!(second_page.page.page, 2);
        }
        "empty" => {
            let result = runtime
                .block_on(api::source_search_scoped_result(
                    &base, "", "source-a", "missing", 1, false,
                ))
                .unwrap();
            assert!(result.page.items.is_empty());
            assert_eq!(result.page.total, 0);
        }
        "failed" => {
            let result = runtime.block_on(api::source_search_scoped_result(
                &base, "", "source-a", "needle", 1, false,
            ));
            assert!(result.is_err());
        }
        "authenticated" => {
            let base = format!("{}/", base.trim_end_matches('/'));
            moontv_native::api_transport::install(&base, "fixture-token-only", "localstorage");
            let result = runtime
                .block_on(api::source_search_scoped_result(
                    &base,
                    "fixture-token-only",
                    "source-a",
                    "needle",
                    1,
                    false,
                ))
                .unwrap();
            assert_eq!(result.page.items.len(), 1);
            assert_eq!(result.page.items[0].title, "Needle Authenticated");
            assert!(result.all_items.is_none());
        }
        _ => panic!("unexpected fixture scenario"),
    }
}
