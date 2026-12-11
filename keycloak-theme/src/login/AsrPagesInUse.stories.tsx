import type { Meta, StoryObj } from "@storybook/react";
import { createKcPageStory } from "./KcPageStory";

// The Keycloak pages an ASR user can actually reach, read from the realm exports
// (infrastructure/azure-cluster/keycloak/realms/): the participant realm `asr-participant` and the
// admin realm `asr-admin`. The per-page folders under login/ hold every page Keycloak can
// render; most of them are switched off in both realms. Design checks start here.
//
// Two entries are unconfirmed: the username-first page and the organisation picker. The
// participant realm has organisations enabled, which can route a login through either.

const fieldError = (field: string, message: string) => ({
    existsError: (fieldName: string, ...others: string[]) => [fieldName, ...others].includes(field),
    get: (fieldName: string) => (fieldName === field ? message : "")
});

const Login = createKcPageStory({ pageId: "login.ftl" }).KcPageStory;
const LoginUsername = createKcPageStory({ pageId: "login-username.ftl" }).KcPageStory;
const LoginPassword = createKcPageStory({ pageId: "login-password.ftl" }).KcPageStory;
const ResetPassword = createKcPageStory({ pageId: "login-reset-password.ftl" }).KcPageStory;
const EmailCode = createKcPageStory({ pageId: "otp-form.ftl" }).KcPageStory;
const UpdatePassword = createKcPageStory({ pageId: "login-update-password.ftl" }).KcPageStory;
const PageExpired = createKcPageStory({ pageId: "login-page-expired.ftl" }).KcPageStory;
const UpdateProfile = createKcPageStory({ pageId: "login-update-profile.ftl" }).KcPageStory;
const Info = createKcPageStory({ pageId: "info.ftl" }).KcPageStory;
const ErrorPage = createKcPageStory({ pageId: "error.ftl" }).KcPageStory;
const SelectOrganization = createKcPageStory({ pageId: "select-organization.ftl" }).KcPageStory;
const LogoutConfirm = createKcPageStory({ pageId: "logout-confirm.ftl" }).KcPageStory;
const FrontchannelLogout = createKcPageStory({ pageId: "frontchannel-logout.ftl" }).KcPageStory;
const IdpReviewProfile = createKcPageStory({ pageId: "idp-review-user-profile.ftl" }).KcPageStory;
const IdpLinkConfirm = createKcPageStory({ pageId: "login-idp-link-confirm.ftl" }).KcPageStory;
const IdpLinkEmail = createKcPageStory({ pageId: "login-idp-link-email.ftl" }).KcPageStory;

const meta = {
    title: "ASR pages in use",
    component: Login
} satisfies Meta<typeof Login>;

export default meta;

type Story = StoryObj<typeof meta>;

// The phone width the auth drop's mobile view and the PR checks use. Keycloak's own CSS has
// breakpoints, so a narrow wrapper would not do: the story frame itself is this wide.
const mobile = {
    viewport: {
        viewports: { phone: { name: "Phone (390)", styles: { width: "390px", height: "844px" }, type: "mobile" } },
        defaultViewport: "phone"
    }
};

// --- Signing in -------------------------------------------------------------------------

export const SignInParticipant: Story = {
    name: "Sign in — participant",
    render: () => <Login />
};

export const SignInParticipantMobile: Story = {
    name: "Sign in — participant, mobile",
    parameters: mobile,
    render: () => <Login />
};

export const SignInAdmin: Story = {
    name: "Sign in — admin",
    render: () => <Login kcContext={{ themeName: "asr-admin" }} />
};

export const SignInWithEherkenning: Story = {
    name: "Sign in — participant, with the eHerkenning button",
    render: () => (
        <Login
            kcContext={{
                social: {
                    displayInfo: true,
                    providers: [
                        {
                            alias: "eherkenning-sim",
                            displayName: "Simulated eHerkenning (broker)",
                            providerId: "oidc",
                            loginUrl: "#",
                            iconClasses: ""
                        }
                    ]
                }
            }}
        />
    )
};

export const SignInInvalidCredentials: Story = {
    name: "Sign in — invalid credentials",
    render: () => (
        <Login
            kcContext={{
                login: { username: "applicant@example.org" },
                messagesPerField: {
                    existsError: (fieldName: string, ...others: string[]) =>
                        [fieldName, ...others].some(name => name === "username" || name === "password"),
                    get: (fieldName: string) => (fieldName === "username" ? "Invalid username or password." : "")
                }
            }}
        />
    )
};

export const SignInSessionExpired: Story = {
    name: "Sign in — with a flash message",
    render: () => (
        <Login
            kcContext={{
                message: {
                    type: "error",
                    summary: "The time allotted for the connection has elapsed. The login process will restart from the beginning."
                }
            }}
        />
    )
};

export const UsernameFirst: Story = {
    name: "Username first (unconfirmed)",
    render: () => <LoginUsername />
};

export const PasswordOnly: Story = {
    name: "Password only — eHerkenning re-authentication",
    render: () => <LoginPassword />
};

export const SelectOrganizationStory: Story = {
    name: "Organisation picker (unconfirmed)",
    render: () => <SelectOrganization />
};

// --- Forgotten password -----------------------------------------------------------------

export const ResetPasswordDefault: Story = {
    name: "Forgot password",
    render: () => <ResetPassword />
};

export const ResetPasswordMobile: Story = {
    name: "Forgot password — mobile",
    parameters: mobile,
    render: () => <ResetPassword />
};

// After "Submit", Keycloak goes back to the sign-in page with this success message (the auth drop's
// "Reset password — Sent" state).
export const ResetPasswordSent: Story = {
    name: "Forgot password — sent",
    render: () => (
        <Login
            kcContext={{
                message: { type: "success", summary: "You should receive an email shortly with further instructions." }
            }}
        />
    )
};

export const ResetPasswordError: Story = {
    name: "Forgot password — field error",
    render: () => <ResetPassword kcContext={{ messagesPerField: fieldError("username", "Please specify username.") }} />
};

export const EmailCodeDefault: Story = {
    name: "Email code",
    render: () => <EmailCode />
};

export const EmailCodeError: Story = {
    name: "Email code — wrong code",
    render: () => <EmailCode kcContext={{ messagesPerField: fieldError("totp", "Invalid authenticator code.") }} />
};

// --- Activation and new password --------------------------------------------------------

export const ActivateAccount: Story = {
    name: "Activate account / new password",
    render: () => <UpdatePassword />
};

export const ActivateAccountMobile: Story = {
    name: "Activate account / new password — mobile",
    parameters: mobile,
    render: () => <UpdatePassword />
};

export const ActivateAccountError: Story = {
    name: "Activate account — field error",
    render: () => (
        <UpdatePassword kcContext={{ messagesPerField: fieldError("password", "Password must be at least 8 characters long.") }} />
    )
};

export const LinkExpired: Story = {
    name: "Activation link expired",
    render: () => <PageExpired />
};

// The realm's UPDATE_PROFILE and VERIFY_PROFILE required actions: Keycloak asks for missing
// profile fields (first and last name) after sign-in. Seen on the preview environment.
export const UpdateAccountInformation: Story = {
    name: "Update account information",
    render: () => <UpdateProfile />
};

// --- Messages ---------------------------------------------------------------------------

export const InfoDefault: Story = {
    name: "Info message",
    render: () => <Info />
};

export const ErrorDefault: Story = {
    name: "Error message",
    render: () => <ErrorPage />
};

// --- Signing out ------------------------------------------------------------------------

export const LogoutConfirmDefault: Story = {
    name: "Log out — confirm",
    render: () => <LogoutConfirm />
};

export const FrontchannelLogoutDefault: Story = {
    name: "Log out — in progress",
    render: () => <FrontchannelLogout />
};

// --- eHerkenning ------------------------------------------------------------------------

export const IdpReviewProfileDefault: Story = {
    name: "eHerkenning — review profile",
    render: () => <IdpReviewProfile />
};

export const IdpLinkConfirmDefault: Story = {
    name: "eHerkenning — account already exists",
    render: () => <IdpLinkConfirm />
};

export const IdpLinkEmailDefault: Story = {
    name: "eHerkenning — link by email",
    render: () => <IdpLinkEmail />
};
