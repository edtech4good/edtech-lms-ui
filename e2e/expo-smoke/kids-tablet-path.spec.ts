/** The kids learner path on a tablet held sideways. See kidsPath.ts. */
import { test } from "@playwright/test";
import { kidsPathTests } from "./kidsPath";

test.describe("expo web kids learner path (tablet)", () => {
  kidsPathTests({ width: 1280, height: 800 });
});
