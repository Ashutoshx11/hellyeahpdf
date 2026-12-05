import assert from "node:assert/strict"
import { test } from "node:test"

import { CODE_LENGTH, createShareCode, linkedJoinText, parseShareCode, roomIdFor, shareLink } from "../../../features/p2p-share/model/share-code.ts"

test("a new code is 16 unambiguous characters in groups of four", () => {
  const code = createShareCode()
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/)
  assert.equal(code.replaceAll("-", "").length, CODE_LENGTH)
  assert.notEqual(createShareCode(), code)
  // Every byte value maps into the alphabet.
  assert.equal(createShareCode((bytes) => bytes.fill(255)), "ZZZZ-ZZZZ-ZZZZ-ZZZZ")
})

test("typed or pasted codes are read forgivingly", () => {
  const code = "7K2Q-M9XD-4TRB-HC0W"
  for (const input of ["7K2QM9XD4TRBHC0W", "7k2q m9xd 4trb hc0w", " 7K2Q-M9XD-4TRB-HCOW ", `https://hellyeahpdf.vercel.app/tools/p2p-share#join=${code}`, `#join=${encodeURIComponent(code)}`]) {
    assert.equal(parseShareCode(input), code, input)
  }
  assert.equal(parseShareCode("ABCD-EFGH-IJKL-MN01"), "ABCD-EFGH-1JK1-MN01", "I and L read as 1")
})

test("things that aren't codes are refused", () => {
  for (const input of ["", "1234", "7K2Q-M9XD-4TRB-HC0W-XXXX", "7K2Q-M9XD-4TRB-HCUW", "hello world", "#join="]) assert.equal(parseShareCode(input), null, input)
})

test("a broken link's #join= text is kept so it can be shown, and never throws", () => {
  assert.equal(linkedJoinText("#join=abcd"), "abcd")
  assert.equal(linkedJoinText("#join="), "")
  assert.equal(linkedJoinText("#join=7K2Q%2DM9XD"), "7K2Q-M9XD")
  assert.equal(linkedJoinText("#other=1"), null)
  assert.equal(linkedJoinText(""), null)
  // A link cut off inside a %-escape.
  assert.equal(linkedJoinText("#join=7K2Q%E"), "7K2Q%E")
  assert.equal(parseShareCode("#join=7K2Q%E"), null)
})

test("the link keeps the code after #, and the room name doesn't reveal it", async () => {
  assert.equal(shareLink("https://x.test", "AAAA-BBBB-CCCC-DDDD"), "https://x.test/tools/p2p-share#join=AAAA-BBBB-CCCC-DDDD")
  const room = await roomIdFor("AAAA-BBBB-CCCC-DDDD")
  assert.match(room, /^[0-9a-f]{32}$/)
  assert.equal(room, await roomIdFor("AAAA-BBBB-CCCC-DDDD"))
  assert.notEqual(room, await roomIdFor("AAAA-BBBB-CCCC-DDDE"))
  assert.ok(!room.includes("aaaa"))
})
