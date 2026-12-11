/**
 * Expired-link screen (login-page-expired.ftl).
 *
 * Keycloak drives this page when the authentication session behind a link the visitor followed is
 * no longer valid. The one way forward is back to the login page, so that is the single primary
 * action. The page stays a stock Keycloakify page, themed only.
 */
import { getKcClsx } from "keycloakify/login/lib/kcClsx";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";

export default function LoginPageExpired(props: PageProps<Extract<KcContext, { pageId: "login-page-expired.ftl" }>, I18n>) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;

    const { kcClsx } = getKcClsx({
        doUseDefaultCss,
        classes
    });

    const { url } = kcContext;

    const { msg } = i18n;

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            headerNode={msg("asrLinkExpiredTitle")}
        >
            <p className="asrActivateLead">{msg("asrLinkExpiredLead")}</p>
            <div id="kc-form-buttons" className={kcClsx("kcFormButtonsClass")}>
                <a
                    id="loginBackLink"
                    href={url.loginUrl}
                    className={kcClsx("kcButtonClass", "kcButtonPrimaryClass", "kcButtonBlockClass", "kcButtonLargeClass")}
                >
                    {msg("asrLinkExpiredBackToLogin")}
                </a>
            </div>
        </Template>
    );
}
