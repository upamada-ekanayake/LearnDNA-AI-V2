"""P7-3: concurrent POST /items/next creates one item per loop and the returned item can be answered."""
import threading
import time

from fastapi.testclient import TestClient

from tests.loop_run import BASE, Loop

THREADS = 8


def widen_race_window(loop: Loop) -> None:
    """Make the check-then-create gap wide so a missing lock shows up on every run."""
    repo = loop.app.state.items
    original = repo.find_unanswered

    def slow(*args, **kwargs):
        found = original(*args, **kwargs)
        time.sleep(0.05)
        return found

    repo.find_unanswered = slow


def concurrent_next(loop: Loop) -> list[dict]:
    widen_race_window(loop)
    barrier = threading.Barrier(THREADS)
    results: list = [None] * THREADS

    def work(i: int) -> None:
        client = TestClient(loop.app, raise_server_exceptions=False)
        barrier.wait()
        r = client.post(f"{BASE}/{loop.sid}/items/next", json={}, headers=loop.h)
        results[i] = (r.status_code, r.json())

    threads = [threading.Thread(target=work, args=(i,)) for i in range(THREADS)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


def assert_single_item(loop: Loop, results: list, kind: str) -> dict:
    assert all(code == 200 for code, _ in results), results
    ids = {body["id"] for _, body in results}
    assert len(ids) == 1
    stored = [i for i in loop.app.state.items.list_for_session(loop.sid) if i["kind"] == kind]
    assert len(stored) == 1
    return results[0][1]


def test_concurrent_transfer_next_creates_one_item_and_it_can_be_answered():
    loop = Loop(rating=3)
    loop.diagnose("A")
    loop.to_transfer("A")
    assert loop.state == "TRANSFER"
    item = assert_single_item(loop, concurrent_next(loop), "transfer")
    body = loop.item_body(item["id"], "A", "after")
    answered = loop.post("responses", body)
    assert answered.status_code == 200, answered.text
    assert answered.json()["next"]["state"] == "PROFILE_UPDATED"


def test_concurrent_diagnostic_next_creates_one_item_and_it_can_be_answered():
    loop = Loop(rating=3)
    item = assert_single_item(loop, concurrent_next(loop), "diagnostic")
    answered = loop.post("responses", loop.item_body(item["id"], "A", "before"))
    assert answered.status_code == 200, answered.text
