import { useEffect } from "react";
import { clsx } from "keycloakify/tools/clsx";
import { kcSanitize } from "keycloakify/lib/kcSanitize";
import type { TemplateProps } from "keycloakify/login/TemplateProps";
import { getKcClsx } from "keycloakify/login/lib/kcClsx";
import { useSetClassName } from "keycloakify/tools/useSetClassName";
import { useInitialize } from "keycloakify/login/Template.useInitialize";
import type { I18n } from "./i18n";
import { inPortalOrder } from "./languageOrder";
import type { KcContext } from "./KcContext";

export default function Template(props: TemplateProps<KcContext, I18n>) {
    const {
        displayInfo = false,
        displayMessage = true,
        displayRequiredFields = false,
        headerNode,
        socialProvidersNode = null,
        infoNode = null,
        documentTitle,
        bodyClassName,
        kcContext,
        i18n,
        doUseDefaultCss,
        classes,
        children
    } = props;

    const { kcClsx } = getKcClsx({ doUseDefaultCss, classes });

    const { msg, msgStr, currentLanguage, enabledLanguages } = i18n;

    const { realm, auth, url, message, isAppInitiatedAction } = kcContext;

    const orderedLanguages = inPortalOrder(enabledLanguages);

    // The Admin Realm's variant (ADR-00033): same page, visibly the administrators' door.
    const isAdminTheme = kcContext.themeName === "asr-admin";

    useEffect(() => {
        document.title = documentTitle ?? msgStr("loginTitle", realm.displayName || realm.name);
    }, []);

    // Keycloak's menu script moves focus to a menu item when the menu opens by click or tap, and
    // when the pointer hovers an item, so `:focus-visible` drew a keyboard ring for mouse and touch
    // users too. Recording the last kind of input lets main.css keep the ring for the keyboard only.
    useEffect(() => {
        const root = document.documentElement;
        const recordInput = (input: "pointer" | "keyboard") => () => {
            if (root.dataset.input !== input) root.dataset.input = input;
        };
        const onPointer = recordInput("pointer");
        const onKeyboard = recordInput("keyboard");
        document.addEventListener("pointerdown", onPointer, true);
        document.addEventListener("pointermove", onPointer, true);
        document.addEventListener("keydown", onKeyboard, true);
        return () => {
            document.removeEventListener("pointerdown", onPointer, true);
            document.removeEventListener("pointermove", onPointer, true);
            document.removeEventListener("keydown", onKeyboard, true);
        };
    }, []);

    useSetClassName({
        qualifiedName: "html",
        className: kcClsx("kcHtmlClass")
    });

    useSetClassName({
        qualifiedName: "body",
        className: bodyClassName ?? kcClsx("kcBodyClass")
    });

    const { isReadyToRender } = useInitialize({ kcContext, doUseDefaultCss });

    if (!isReadyToRender) {
        return null;
    }

    return (
        <div id="asr-login" className={kcClsx("kcLoginClass")}>
            {/* Brand row ABOVE the card, per the auth drop of 2026-08-17 (the login in the
                portal's visual language, DESIGN-FEEDBACK #1): accent diamond + register
                wordmark; on the Admin Realm an amber diamond and the admin badge. The language
                menu sits on the right of this row, as wide as the card, like the portals'
                public header (PublicShell.vue). */}
            <div className="asrBrand">
                <span className={clsx("asrBrandDiamond", isAdminTheme && "asrBrandDiamondAdmin")} aria-hidden="true" />
                <span className="asrBrandName">{msgStr("asrBrandName")}</span>
                {isAdminTheme && (
                    <span className="asrAdminBadge" data-testid="kc-admin-badge">
                        {msgStr("asrAdminBadge")}
                    </span>
                )}
                {enabledLanguages.length > 1 && (
                    <div className={kcClsx("kcLocaleMainClass")} id="kc-locale">
                        <div id="kc-locale-wrapper" className={kcClsx("kcLocaleWrapperClass")}>
                            <div id="kc-locale-dropdown" className={clsx("menu-button-links", kcClsx("kcLocaleDropDownClass"))}>
                                <button
                                    tabIndex={1}
                                    id="kc-current-locale-link"
                                    aria-label={msgStr("languages")}
                                    aria-haspopup="true"
                                    aria-expanded="false"
                                    aria-controls="language-switch1"
                                >
                                    {currentLanguage.languageTag}
                                    <svg className="kc-locale-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                </button>
                                <ul
                                    role="menu"
                                    tabIndex={-1}
                                    aria-labelledby="kc-current-locale-link"
                                    aria-activedescendant=""
                                    id="language-switch1"
                                    className={kcClsx("kcLocaleListClass")}
                                >
                                    {orderedLanguages.map(({ languageTag, label, href }, i) => (
                                        <li key={languageTag} className={kcClsx("kcLocaleListItemClass")} role="none">
                                            <a
                                                role="menuitem"
                                                id={`language-${i + 1}`}
                                                className={kcClsx("kcLocaleItemClass")}
                                                href={href}
                                                aria-current={languageTag === currentLanguage.languageTag ? "true" : undefined}
                                            >
                                                <span>{label}</span>
                                                <span className="kc-locale-code">{languageTag}</span>
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            <div className={kcClsx("kcFormCardClass")}>
                <header className={kcClsx("kcFormHeaderClass")}>
                    {(() => {
                        const node = !(auth !== undefined && auth.showUsername && !auth.showResetCredentials) ? (
                            <h1 id="kc-page-title">{headerNode}</h1>
                        ) : (
                            <div id="kc-username" className={kcClsx("kcFormGroupClass")}>
                                <label id="kc-attempted-username">{auth.attemptedUsername}</label>
                                <a id="reset-login" href={url.loginRestartFlowUrl} aria-label={msgStr("restartLoginTooltip")}>
                                    <div className="kc-login-tooltip">
                                        <i className={kcClsx("kcResetFlowIcon")}></i>
                                        <span className="kc-tooltip-text">{msg("restartLoginTooltip")}</span>
                                    </div>
                                </a>
                            </div>
                        );

                        if (displayRequiredFields) {
                            return (
                                <div className={kcClsx("kcContentWrapperClass")}>
                                    <div className={clsx(kcClsx("kcLabelWrapperClass"), "subtitle")}>
                                        <span className="subtitle">
                                            <span className="required">*</span>
                                            {msg("requiredFields")}
                                        </span>
                                    </div>
                                    <div className="col-md-10">{node}</div>
                                </div>
                            );
                        }

                        return node;
                    })()}
                </header>
                <div id="kc-content">
                    <div id="kc-content-wrapper">
                        {/* App-initiated actions should not see warning messages about the need to complete the action during login. */}
                        {displayMessage && message !== undefined && (message.type !== "warning" || !isAppInitiatedAction) && (
                            <div
                                className={clsx(
                                    `alert-${message.type}`,
                                    kcClsx("kcAlertClass"),
                                    `pf-m-${message?.type === "error" ? "danger" : message.type}`
                                )}
                            >
                                <div className="pf-c-alert__icon">
                                    {message.type === "success" && <span className={kcClsx("kcFeedbackSuccessIcon")}></span>}
                                    {message.type === "warning" && <span className={kcClsx("kcFeedbackWarningIcon")}></span>}
                                    {message.type === "error" && <span className={kcClsx("kcFeedbackErrorIcon")}></span>}
                                    {message.type === "info" && <span className={kcClsx("kcFeedbackInfoIcon")}></span>}
                                </div>
                                <span
                                    className={kcClsx("kcAlertTitleClass")}
                                    dangerouslySetInnerHTML={{
                                        __html: kcSanitize(message.summary)
                                    }}
                                />
                            </div>
                        )}
                        {children}
                        {auth !== undefined && auth.showTryAnotherWayLink && (
                            <form id="kc-select-try-another-way-form" action={url.loginAction} method="post">
                                <div className={kcClsx("kcFormGroupClass")}>
                                    <input type="hidden" name="tryAnotherWay" value="on" />
                                    <a
                                        href="#"
                                        id="try-another-way"
                                        onClick={event => {
                                            document.forms["kc-select-try-another-way-form" as never].requestSubmit();
                                            event.preventDefault();
                                            return false;
                                        }}
                                    >
                                        {msg("doTryAnotherWay")}
                                    </a>
                                </div>
                            </form>
                        )}
                        {socialProvidersNode}
                        {displayInfo && (
                            <div id="kc-info" className={kcClsx("kcSignUpClass")}>
                                <div id="kc-info-wrapper" className={kcClsx("kcInfoAreaWrapperClass")}>
                                    {infoNode}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            <p className="asrFooter">{msgStr("asrFooter")}</p>
        </div>
    );
}
