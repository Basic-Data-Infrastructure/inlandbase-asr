import type { Meta, StoryObj } from "@storybook/react";
import { createKcPageStory } from "../KcPageStory";

const { KcPageStory } = createKcPageStory({ pageId: "login-page-expired.ftl" });

const meta = {
    title: "login/login-page-expired.ftl",
    component: KcPageStory
} satisfies Meta<typeof KcPageStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Default:
 * - Purpose: the themed expired-link screen.
 * - Key aspect: heading "This link has expired", the lead, and a single primary "Back to login" action.
 */
export const Default: Story = {
    render: () => <KcPageStory />
};

/**
 * Dutch:
 * - Purpose: the same screen in Dutch, from our own asrLinkExpired* translations.
 * - Key aspect: nothing here may fall back to English — the bundled Keycloak nl set does not carry
 *   these keys, so a missing translation shows up as an English heading.
 */
export const Dutch: Story = {
    render: () => (
        <KcPageStory
            kcContext={{
                locale: { currentLanguageTag: "nl" }
            }}
        />
    )
};

/**
 * WithErrorMessage:
 * - Purpose: Tests behavior when an error message is displayed along with the page expiration message.
 * - Scenario: Simulates a case where the session expired due to an error, and an error message is displayed alongside the expiration message.
 * - Key Aspect: Ensures that error messages are displayed correctly in addition to the page expiration notice.
 */
export const WithErrorMessage: Story = {
    render: () => (
        <KcPageStory
            kcContext={{
                url: {
                    loginRestartFlowUrl: "/mock-restart-flow",
                    loginAction: "/mock-continue-login"
                },
                message: {
                    type: "error",
                    summary: "An error occurred while processing your session."
                }
            }}
        />
    )
};
