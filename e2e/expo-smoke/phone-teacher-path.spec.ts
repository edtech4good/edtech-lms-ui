/**
 * The teacher's pages on a phone held upright. See teacherPath.ts: everything
 * here runs against invented answers, so no teacher account is needed.
 */
import { test } from "@playwright/test";
import { teacherPathTests } from "./teacherPath";
import { teacherPreviewTests } from "./teacherPreview";

// A zone without clock changes: the pages count days on the calendar.
test.use({ timezoneId: "Asia/Phnom_Penh" });

test.describe("expo web teacher pages (phone)", () => {
  teacherPathTests({ width: 390, height: 844 }, [320, 390]);
});

test.describe("expo web teacher preview (phone)", () => {
  teacherPreviewTests({ width: 390, height: 844 });
});
