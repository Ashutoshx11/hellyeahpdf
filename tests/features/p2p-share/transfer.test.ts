import assert from "node:assert/strict"
import { test } from "node:test"

import type { Session, SessionHandlers } from "../../../features/p2p-share/lib/session.ts"
import { PIECE_BYTES, type Control, type PieceHeader } from "../../../features/p2p-share/model/protocol.ts"
import { Receiver, Sender, checkFiles, type OpenSession } from "../../../features/p2p-share/model/transfer.ts"

/** A pretend network: everyone who opens a session is connected to everyone else, messages arrive in order. */
class Network {
  private members = new Map<string, SessionHandlers>()
  private next = 0
  /** Lets a test pause the connection after this many pieces. */
  pieceBudget = Infinity
  pieceCount = 0
  private queue = Promise.resolve()

  open: OpenSession = async (_code, handlers) => {
    const id = `peer-${++this.next}`
    for (const [other, theirs] of this.members) {
      this.deliver(() => theirs.peerJoined(id))
      this.deliver(() => handlers.peerJoined(other))
    }
    this.members.set(id, handlers)
    const session: Session = {
      sendControl: async (message: Control, target?: string) => {
        const copy = JSON.parse(JSON.stringify(message))
        for (const [other, theirs] of this.members) if (other !== id && (!target || target === other)) this.deliver(() => theirs.control(copy, id))
      },
      sendPiece: async (header: PieceHeader, bytes: Blob, target: string, signal: AbortSignal) => {
        if (signal.aborted) throw new Error("aborted")
        // A paused line stays paused until the test opens it, or the transfer or device goes away.
        while (this.pieceCount >= this.pieceBudget && !signal.aborted && this.members.has(id)) await new Promise((resolve) => setTimeout(resolve, 1))
        if (signal.aborted) throw new Error("aborted")
        if (!this.members.has(id)) throw new Error("disconnected")
        this.pieceCount += 1
        const data = new Uint8Array(await bytes.arrayBuffer())
        const theirs = this.members.get(target)
        if (theirs) this.deliver(() => theirs.piece({ ...header }, data, id))
      },
      leave: async () => this.drop(id),
    }
    return session
  }

  /** The device disappears without saying goodbye, like a closed tab. */
  drop(id: string) {
    if (!this.members.delete(id)) return
    for (const theirs of this.members.values()) this.deliver(() => theirs.peerLeft(id))
  }

  private deliver(run: () => void) {
    this.queue = this.queue.then(run)
  }

  settle = async () => {
    for (let round = 0; round < 50; round++) {
      await this.queue
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
  }
}

function bytes(size: number, seed = 1) {
  const out = new Uint8Array(size)
  for (let index = 0; index < size; index++) out[index] = (index * 31 + seed) % 251
  return out
}
const file = (name: string, size: number, seed = 1) => new File([bytes(size, seed)], name, { type: "application/pdf" })
const contents = async (blob?: Blob) => new Uint8Array(await blob!.arrayBuffer())

async function pair() {
  const network = new Network()
  const sender = new Sender(network.open)
  const receiver = new Receiver(network.open)
  return { network, sender, receiver }
}

test("several files, including an empty one, arrive byte for byte", async () => {
  const { network, sender, receiver } = await pair()
  const big = file("big.pdf", PIECE_BYTES * 2 + 123, 7)
  assert.ok(sender.setFiles([file("a.pdf", 10), file("empty.txt", 0), big]))
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ready")
  assert.deepEqual(receiver.getSnapshot().offered.map((entry) => [entry.name, entry.size]), [["a.pdf", 10], ["empty.txt", 0], ["big.pdf", PIECE_BYTES * 2 + 123]])
  assert.equal(sender.getSnapshot().receivers.length, 1)

  receiver.request()
  await network.settle()
  const state = receiver.getSnapshot()
  assert.equal(state.phase, "done")
  assert.equal(state.received, state.total)
  assert.deepEqual(await contents(state.files[0].blob), bytes(10))
  assert.equal(state.files[1].blob?.size, 0)
  assert.deepEqual(await contents(state.files[2].blob), bytes(PIECE_BYTES * 2 + 123, 7))
  assert.equal(sender.getSnapshot().receivers[0].status, "done")
  assert.equal(sender.getSnapshot().receivers[0].sent, PIECE_BYTES * 2 + 133)
})

test("a receiver can ask for just some files", async () => {
  const { network, sender, receiver } = await pair()
  sender.setFiles([file("a.pdf", 5), file("b.pdf", 6, 2)])
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  receiver.request([receiver.getSnapshot().offered[1].id])
  await network.settle()
  assert.deepEqual(receiver.getSnapshot().files.map((entry) => entry.name), ["b.pdf"])
  assert.deepEqual(await contents(receiver.getSnapshot().files[0].blob), bytes(6, 2))
})

test("the receiver waits for a sender who hasn't added files yet, then sees the list change live", async () => {
  const { network, sender, receiver } = await pair()
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "waiting")
  sender.setFiles([file("late.pdf", 3)])
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ready")
  sender.setFiles([...sender.getSnapshot().files.map((entry) => entry.file), file("later.pdf", 4)])
  await network.settle()
  assert.deepEqual(receiver.getSnapshot().offered.map((entry) => entry.name), ["late.pdf", "later.pdf"])
  assert.equal(new Set(receiver.getSnapshot().offered.map((entry) => entry.id)).size, 2)
})

test("when the sender's tab closes mid-transfer, finished files stay and the rest are dropped", async () => {
  const { network, sender, receiver } = await pair()
  sender.setFiles([file("first.pdf", 10), file("second.pdf", PIECE_BYTES * 3)])
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  network.pieceBudget = 2 // first.pdf, then one piece of second.pdf
  receiver.request()
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "receiving")
  network.drop("peer-1")
  await network.settle()
  const state = receiver.getSnapshot()
  assert.equal(state.phase, "ended")
  assert.match(state.notice!, /sender left before everything arrived/)
  assert.deepEqual(state.files.map((entry) => entry.name), ["first.pdf"])
  assert.ok(state.files[0].blob)
})

test("stopping on purpose tells receivers, mid-transfer or not", async () => {
  const { network, sender, receiver } = await pair()
  sender.setFiles([file("a.pdf", PIECE_BYTES * 3)])
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  network.pieceBudget = 1
  receiver.request()
  await network.settle()
  await sender.stop()
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ended")
  assert.match(receiver.getSnapshot().notice!, /stopped sharing before everything arrived/)
  assert.deepEqual(receiver.getSnapshot().files, [])
  assert.equal(sender.getSnapshot().phase, "stopped")
})

test("a receiver can cancel, and ask again afterwards", async () => {
  const { network, sender, receiver } = await pair()
  sender.setFiles([file("a.pdf", PIECE_BYTES * 3, 3)])
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  network.pieceBudget = 1
  receiver.request()
  await network.settle()
  receiver.cancel()
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ready")
  assert.equal(sender.getSnapshot().receivers[0].status, "cancelled")
  // Pieces still on their way from before the cancel are ignored.
  network.pieceBudget = Infinity
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ready")

  network.pieceCount = 0
  receiver.request()
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "done")
  assert.deepEqual(await contents(receiver.getSnapshot().files[0].blob), bytes(PIECE_BYTES * 3, 3))
})

test("two receivers get their own copies at the same time", async () => {
  const network = new Network()
  const sender = new Sender(network.open)
  const one = new Receiver(network.open)
  const two = new Receiver(network.open)
  sender.setFiles([file("a.pdf", PIECE_BYTES + 5, 4)])
  await sender.start("CODE")
  await one.join("CODE")
  await two.join("CODE")
  await network.settle()
  // Receivers see each other too, but only the sender offers files.
  one.request()
  two.request()
  await network.settle()
  for (const receiver of [one, two]) {
    assert.equal(receiver.getSnapshot().phase, "done")
    assert.deepEqual(await contents(receiver.getSnapshot().files[0].blob), bytes(PIECE_BYTES + 5, 4))
  }
  assert.deepEqual(sender.getSnapshot().receivers.map((entry) => entry.status), ["done", "done"])
})

test("a second device pretending to be the sender is ignored while the real one is there", async () => {
  const network = new Network()
  const sender = new Sender(network.open)
  const receiver = new Receiver(network.open)
  sender.setFiles([file("real.pdf", 3)])
  await sender.start("CODE")
  await receiver.join("CODE")
  await network.settle()
  const impostor = new Sender(network.open)
  impostor.setFiles([file("fake.exe", 3)])
  await impostor.start("CODE")
  await network.settle()
  assert.deepEqual(receiver.getSnapshot().offered.map((entry) => entry.name), ["real.pdf"])
})

test("pieces that don't add up are refused and the file is not offered", async () => {
  const network = new Network()
  const receiver = new Receiver(network.open)
  let liar: Session | null = null
  let transfer = ""
  liar = await network.open("CODE", {
    peerJoined: (peer) => void liar!.sendControl({ type: "manifest", files: [{ id: "x", name: "x.pdf", size: 4, type: "" }] }, peer),
    peerLeft: () => {},
    control: (message) => { if (message.type === "request") transfer = message.transfer },
    piece: () => {},
    problem: () => {},
  })
  await receiver.join("CODE")
  await network.settle()
  receiver.request()
  await network.settle()
  const signal = new AbortController().signal
  // A stray piece from some other transfer is ignored...
  await liar.sendPiece({ transfer: "old", fileId: "x", index: 0, offset: 0, last: true }, new Blob([new Uint8Array(4)]), "peer-2", signal)
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "receiving")
  // ...but one for this transfer that is too big is refused.
  await liar.sendPiece({ transfer, fileId: "x", index: 0, offset: 0, last: true }, new Blob([new Uint8Array(8)]), "peer-2", signal)
  await network.settle()
  assert.equal(receiver.getSnapshot().phase, "ready")
  assert.match(receiver.getSnapshot().notice!, /bigger than the sender said/)
  assert.deepEqual(receiver.getSnapshot().files, [])
})

test("file limits are explained", () => {
  assert.equal(checkFiles([{ name: "a", size: 1 }]), null)
  assert.match(checkFiles([{ name: "huge.iso", size: 3 * 1024 ** 3 }])!, /huge.iso.*over 2 GB/)
  assert.match(checkFiles(Array(3).fill({ name: "a", size: 1.5 * 1024 ** 3 }))!, /over 4 GB/)
  assert.match(checkFiles(Array(501).fill({ name: "a", size: 1 }))!, /at most 500/)
})
