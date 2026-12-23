import {isBusy, subscribeBusy, whileBusy} from "./activity";

describe("whileBusy", () => {
  it("is busy for exactly as long as the work, and clears when it fails", async () => {
    const seen = [];
    const stop = subscribeBusy(() => seen.push(isBusy("concerts")));
    let during;
    await whileBusy("concerts", async () => { during = isBusy("concerts"); });
    expect(during).toBe(true);
    expect(isBusy("concerts")).toBe(false);
    await expect(whileBusy("concerts", async () => { throw new Error("503"); })).rejects.toThrow("503");
    expect(isBusy("concerts")).toBe(false);
    expect(seen).toEqual([true, false, true, false]);
    expect(isBusy("releases")).toBe(false);
    stop();
  });
});
