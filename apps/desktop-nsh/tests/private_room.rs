use moontv_native::{
    api,
    rooms::{Socket, endpoint},
};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::mpsc;

#[test]
fn older_servers_never_receive_room_credentials() {
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    for (status, reply) in [
        ("404 Not Found", "{}"),
        ("200 OK", r#"{"WatchRoom":{"enabled":true}}"#),
        ("200 OK", r#"{"protocol":1,"ticket":""}"#),
    ] {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        moontv_native::api_transport::install(&base, "local-fixture", "localstorage");
        let legacy = std::thread::spawn(move || {
            listener.set_nonblocking(true).unwrap();
            let deadline = std::time::Instant::now() + Duration::from_secs(5);
            let mut incoming = listener.incoming();
            let mut stream = loop {
                match incoming.next().unwrap() {
                    Ok(stream) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        assert!(std::time::Instant::now() < deadline, "no request");
                        std::thread::sleep(Duration::from_millis(10));
                    }
                    Err(e) => panic!("{e}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut request = BufReader::new(&stream).lines();
            let first = request.next().unwrap().unwrap();
            assert!(first.starts_with("GET /api/private-room HTTP/"));
            for header in request {
                if header.unwrap().is_empty() {
                    break;
                }
            }
            write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                reply.len()
            )
            .unwrap();
        });
        assert!(runtime.block_on(endpoint(&base, "local-fixture")).is_err());
        legacy.join().unwrap();
        moontv_native::api_transport::clear();
    }
}

async fn event(rx: &mut mpsc::Receiver<(String, Value)>, expected: &str) -> Value {
    tokio::time::timeout(Duration::from_secs(8), async {
        while let Some((name, data)) = rx.recv().await {
            if name == expected {
                return data;
            }
            assert!(
                !name.starts_with("play:"),
                "unexpected {name} waiting for {expected}"
            );
        }
        panic!("connection closed")
    })
    .await
    .expect("event timeout")
}

#[test]
#[ignore = "requires scripts/check-home-hero.cjs disposable Redis fixture"]
fn private_room_two_accounts() {
    let base = std::env::var("NTV_TEST_BASE").unwrap();
    assert_eq!(base, "http://127.0.0.1:18474");
    let pass = std::env::var("NTV_TEST_PASSWORD").unwrap();
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
        assert!(endpoint(&base,"").await.is_err());
        if let Ok(id)=std::env::var("NTV_TEST_JOIN") {
            let viewer=api::login(&base,"fixture_viewer",&pass).await.unwrap();
            let (peer,mut b)=Socket::open(endpoint(&base,&viewer.token).await.unwrap()).await.unwrap();
            let join=json!({"roomId":id,"password":pass,"userName":"forged"});
            let reply=peer.ask("room:join",Some(&join)).await.unwrap();
            assert!(reply["room"]["ownerToken"].is_null());
            let detail=api::detail(&base,&viewer.token,"licensed.vod-01.test","1",None).await.unwrap();
            assert!(!detail.episodes.is_empty());
            peer.emit("play:update",Some(&json!({"type":"play","source":"licensed.vod-01.test","videoId":"1","episode":1,"currentTime":99.0,"isPlaying":true,"playbackRate":1.0}))).unwrap();
            peer.emit("chat:message",Some(&json!({"content":"你好 🌙"}))).unwrap();
            for (playing,seconds) in [(true,15.0),(false,19.0),(false,31.5),(true,31.5),(false,31.5),(true,31.5),(false,31.5)] {
                let value=event(&mut b,"play:update").await;
                assert_eq!(value["currentTime"].as_f64(),Some(seconds));
                assert_eq!(value["isPlaying"],playing);
                assert_eq!(value["videoId"],"1");
                assert_eq!(value["source"],"licensed.vod-01.test");
                assert_eq!(value["episode"],1);
                assert_eq!(value["playbackRate"].as_f64(),Some(1.0));
                assert!(value.get("url").is_none());
            }
            event(&mut b,"room:deleted").await;
            return;
        }
        let owner=api::login(&base,"fixture_owner",&pass).await.unwrap();
        let detail=api::detail(&base,&owner.token,"licensed.vod-01.test","1",None).await.unwrap();
        assert!(!detail.episodes.is_empty());
        let target=endpoint(&base,&owner.token).await.unwrap();
        let (host,mut a)=Socket::open(target.clone()).await.unwrap();
        assert!(Socket::open(target).await.is_err());
        let created=host.ask("room:create",Some(&json!({"name":"私密放映","password":pass}))).await.unwrap();
        let room=&created["room"];
        let mut child=std::process::Command::new(std::env::current_exe().unwrap())
          .args(["--ignored","--exact","private_room_two_accounts"])
          .env("NTV_TEST_JOIN",room["id"].as_str().unwrap()).spawn().unwrap();
        assert_eq!(event(&mut a,"room:member-joined").await["name"],"fixture_viewer");
        let mut play=json!({"type":"play","source":"licensed.vod-01.test","videoId":"1","episode":1,"currentTime":15.0,"isPlaying":true,"playbackRate":1.0});
        assert_eq!(event(&mut a,"chat:message").await["content"],"你好 🌙");
        for (playing,seconds) in [(true,15.0),(false,19.0),(false,31.5),(true,31.5)] {
            play["isPlaying"]=json!(playing);
            play["currentTime"]=json!(seconds);
            host.emit("play:update",Some(&play)).unwrap();
            tokio::time::sleep(Duration::from_millis(90)).await;
        }
        host.emit("play:owner-leave",None).unwrap();
        host.emit("play:update",Some(&play)).unwrap();
        tokio::time::sleep(Duration::from_millis(120)).await;
        drop(host);
        tokio::time::sleep(Duration::from_millis(500)).await;
        let (again,_rx)=Socket::open(endpoint(&base,&owner.token).await.unwrap()).await.unwrap();
        let mut resume=json!({"roomId":room["id"],"password":pass});
        resume["ownerToken"]=room["ownerToken"].clone();
        let restored=again.ask("room:join",Some(&resume)).await.unwrap();
        assert_eq!(restored["room"]["ownerId"],again.id);
        assert_eq!(restored["room"]["currentState"]["currentTime"],31.5);
        assert_eq!(restored["room"]["currentState"]["source"],"licensed.vod-01.test");
        again.emit("room:leave",None).unwrap();
        assert!(tokio::task::spawn_blocking(move||child.wait().unwrap()).await.unwrap().success());
    });
}
