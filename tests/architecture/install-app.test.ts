import assert from "node:assert/strict"
import { test } from "node:test"

import { platformGuide } from "../../lib/workspace/install-app.ts"

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1"
const MAC_SAFARI = (version: number) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version}.1 Safari/605.1.15`
const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"

test("install instructions: Share menu on iPhone and iPad, File menu in Safari 17+, nothing elsewhere", () => {
  assert.equal(platformGuide(IPHONE, "iPhone", 5), "ios")
  assert.equal(platformGuide(IPHONE_CHROME, "iPhone", 5), "ios", "every iOS browser adds to the Home Screen from Share")
  assert.equal(platformGuide(MAC_SAFARI(18), "MacIntel", 5), "ios", "an iPad says it's a Mac but has a touch screen")
  assert.equal(platformGuide(MAC_SAFARI(18), "MacIntel", 0), "safari")
  assert.equal(platformGuide(MAC_SAFARI(16), "MacIntel", 0), "none", "Add to Dock arrived in Safari 17")
  assert.equal(platformGuide(MAC_CHROME, "MacIntel", 0), "none", "Chrome offers its own dialog instead")
  assert.equal(platformGuide(FIREFOX, "Linux x86_64", 0), "none")
})
