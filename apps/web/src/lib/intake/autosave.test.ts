import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Autosave, type SaveState } from "./autosave"

type Form = { name: string; city: string }

function setup() {
  const states: SaveState[] = []
  const answers: ((ok: boolean) => void)[] = []
  const send = vi.fn((_: Partial<Form>) => new Promise<boolean>((done) => answers.push(done)))
  const saver = new Autosave<Form>(send, (state) => states.push(state))
  return { saver, send, states, answer: (ok: boolean) => answers.shift()!(ok) }
}

describe("Autosave", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("saves once, after the last keystroke, only what changed", async () => {
    const { saver, send, states, answer } = setup()
    saver.add({ name: "A" })
    await vi.advanceTimersByTimeAsync(500)
    saver.add({ name: "As" })
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(800)
    expect(send.mock.calls).toEqual([[{ name: "As" }]])
    expect(saver.unsaved).toBe(true)
    answer(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toBe("saved")
    expect(saver.unsaved).toBe(false)
  })

  it("never runs two saves at once", async () => {
    const { saver, send, states, answer } = setup()
    saver.add({ name: "Asha" })
    await vi.advanceTimersByTimeAsync(800)
    saver.add({ city: "Pune" })
    const done = saver.flush()
    await vi.advanceTimersByTimeAsync(2000)
    expect(send).toHaveBeenCalledTimes(1)
    answer(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenLastCalledWith({ city: "Pune" })
    expect(states).not.toContain("saved")
    answer(true)
    expect(await done).toBe(true)
  })

  it("keeps what failed, under what is newer, and tries again", async () => {
    const { saver, send, states, answer } = setup()
    saver.add({ name: "Asha", city: "Pune" })
    await vi.advanceTimersByTimeAsync(800)
    saver.add({ city: "Dubai" })
    saver.stop()
    answer(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(states.at(-1)).toBe("failed")
    await vi.advanceTimersByTimeAsync(8000)
    expect(send).toHaveBeenLastCalledWith({ name: "Asha", city: "Dubai" })
  })

  it("counts a broken connection as not saved", async () => {
    const saver = new Autosave<Form>(
      () => Promise.reject(new Error("offline")),
      () => {}
    )
    saver.add({ name: "Asha" })
    expect(await saver.flush()).toBe(false)
    expect(saver.unsaved).toBe(true)
    saver.stop()
  })
})
