// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import KcPage from "../KcPage";
import type { KcContext } from "../KcContext";

// The override is replaced by a marker, so the test sees which component KcPage dispatched to
// and not what that component renders (SelectOrganization.test.tsx covers the rendering).
vi.mock("../pages/SelectOrganization", () => ({
    default: () => <div data-testid="asr-select-organization" />
}));
vi.mock("../i18n", () => ({ useI18n: () => ({ i18n: {} }) }));

// Tells React this is a test environment, so act() flushes the lazy page instead of warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("KcPage", () => {
    const host = document.createElement("div");
    const root = createRoot(host);

    afterEach(() => act(() => root.unmount()));

    it("renders our organisation picker for select-organization.ftl, not Keycloakify's default page", async () => {
        const kcContext = { pageId: "select-organization.ftl" } as unknown as KcContext;

        await act(async () => root.render(<KcPage kcContext={kcContext} />));

        await vi.waitFor(() => expect(host.querySelector('[data-testid="asr-select-organization"]')).not.toBeNull());
    });
});
