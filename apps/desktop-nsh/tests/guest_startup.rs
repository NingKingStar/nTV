use nsh_core::{
    element::Root,
    geometry::{px, size},
};
use nsh_engine::EngineConfig;
use nsh_testing::Headless;
use std::time::Duration;

#[test]
#[ignore = "Run via the loopback guest startup fixture"]
fn guest_startup() {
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
    let timeout = Duration::from_secs(20);
    let mut app = Headless::start(EngineConfig::new(Root::of::<moontv_native::App>())).unwrap();
    app.set_viewport(size(px(1260.), px(820.))).unwrap();
    app.first_render().unwrap();

    match scenario.as_str() {
        "populated" => {
            app.wait_for_within("访客已连接", timeout).unwrap();
            app.wait_for_within("夹具首页推荐", timeout).unwrap();
            app.wait_for_within("夹具目录作品", timeout).unwrap();
        }
        "empty" => {
            app.wait_for_within("访客已连接", timeout).unwrap();
            app.wait_for_within("服务器暂未发布首页推荐", timeout)
                .unwrap();
            app.wait_for_within("公开片库暂无作品", timeout).unwrap();
            app.press("登录后查看授权片源").unwrap();
            app.wait_for("id:guest-account").unwrap();
            app.press("返回浏览").unwrap();
        }
        "failed" => {
            app.wait_for_within("访客连接失败", timeout).unwrap();
            app.wait_for("首页推荐读取失败").unwrap();
            app.wait_for("公开片库暂不可用").unwrap();
            app.press("重试推荐").unwrap();
            app.wait_for_within("访客已连接", timeout).unwrap();
            app.wait_for("服务器暂未发布首页推荐").unwrap();
            app.press("重试频道").unwrap();
            app.wait_for_within("公开片库暂无作品", timeout).unwrap();
        }
        "account" => {
            app.wait_for_within("访客已连接", timeout).unwrap();
            app.press("连接状态").unwrap();
            app.type_text("id:guest-account", "guest-fixture").unwrap();
            let secret = "id:field-本站密码";
            app.type_text(secret, "synthetic-fixture").unwrap();
            app.submit(secret).unwrap();
            app.wait_for_gone("访客已连接", timeout).unwrap();
            app.wait_for_gone("id:guest-account", timeout).unwrap();
            app.wait_for("已连接").unwrap();
        }
        _ => panic!("unexpected fixture scenario"),
    }
}
