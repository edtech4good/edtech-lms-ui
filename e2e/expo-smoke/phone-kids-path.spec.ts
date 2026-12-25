/** The kids learner path on a phone held upright. See kidsPath.ts. */
import { test } from "@playwright/test";
import { kidsDoubleTapTest, kidsPathTests } from "./kidsPath";

test.describe("expo web kids learner path (phone)", () => {
  kidsPathTests({ width: 390, height: 844 });
});

test.describe("expo web kids double tap (phone)", () => {
  kidsDoubleTapTest();
});
