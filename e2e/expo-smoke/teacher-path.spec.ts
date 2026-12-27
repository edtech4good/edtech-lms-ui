/**
 * The teacher's pages on a wide window, and one test per design against the
 * real student API: it needs a student API that has the six teacher routes, and
 * is skipped where `teacher/classes` answers 404. The corporate one also needs
 * E2E_EXPO_CORPORATE_TEACHER. See teacherPath.ts.
 */
import { test } from "@playwright/test";
import { teacherPathTests, teacherRealServerTests } from "./teacherPath";
import { teacherPreviewTests, teacherPreviewRealServerTests } from "./teacherPreview";

// A zone without clock changes: the pages count days on the calendar.
test.use({ timezoneId: "Asia/Phnom_Penh" });

test.describe("expo web teacher pages (wide)", () => {
  teacherPathTests({ width: 1280, height: 800 }, [820, 1280]);
});

test.describe("expo web teacher pages, real student API", () => {
  teacherRealServerTests({ width: 1280, height: 800 });
});

test.describe("expo web teacher preview (wide)", () => {
  teacherPreviewTests({ width: 1280, height: 800 });
});

test.describe("expo web teacher preview, real student API", () => {
  teacherPreviewRealServerTests({ width: 1280, height: 800 });
});
