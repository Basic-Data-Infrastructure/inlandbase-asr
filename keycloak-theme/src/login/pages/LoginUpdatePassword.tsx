/**
 * Set-password / account-activation screen (login-update-password.ftl).
 *
 * Keycloak drives this page for the UPDATE_PASSWORD required action, which the ASR intake fires as an action-token
 * email (TDR-CORE-0110). It doubles as the applicant's account-*activation* screen, so — unlike the stock
 * keycloakify page — it carries an activation heading and lead copy matching the portal prototype's `m_activate`
 * frame. Once the password is set, Keycloak redirects the applicant to the participant portal's `/my-requests` landing
 * (redirect wired server-side in KeycloakApplicantAccountProvisioner).
 */
import { useState, useMemo, useEffect } from "react";
import type { JSX } from "react";
import { useIsPasswordRevealed } from "keycloakify/tools/useIsPasswordRevealed";
import { kcSanitize } from "keycloakify/lib/kcSanitize";
import { getKcClsx, type KcClsx } from "keycloakify/login/lib/kcClsx";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";

export default function LoginUpdatePassword(props: PageProps<Extract<KcContext, { pageId: "login-update-password.ftl" }>, I18n>) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;

    const { kcClsx } = getKcClsx({
        doUseDefaultCss,
        classes
    });

    const { msg, msgStr } = i18n;

    const { url, messagesPerField, isAppInitiatedAction } = kcContext;

    const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
    const [isSubmitted, setIsSubmitted] = useState(false);

    useEffect(() => {
        if (sessionStorage.getItem("kc-submitted-page") === kcContext.pageId) {
            setIsSubmitted(true);
            sessionStorage.removeItem("kc-submitted-page");
        }
    }, [kcContext.pageId]);

    /**
     * Suppression logic for field-level errors (COMP-714, COMP-683, COMP-683 follow-up): hide
     * validation messages until the user has interacted with the specific field or a submission
     * has occurred. Keycloak otherwise pre-validates empty required password fields on the first
     * load of the UPDATE_PASSWORD action, surfacing confusing red errors before the applicant has
     * typed a single character. We track submission via sessionStorage to ensure errors are shown
     * immediately after a failed POST (which reloads the page), but stay hidden on the initial GET.
     */
    const messagesPerFieldDelayed = useMemo(() => {
        return {
            ...messagesPerField,
            existsError: (fieldName: string, ...otherFieldNames: string[]): boolean => {
                if (isSubmitted) {
                    return messagesPerField.existsError(fieldName, ...otherFieldNames);
                }
                const touched = [fieldName, ...otherFieldNames].filter(name => touchedFields.has(name));
                return touched.length > 0 && messagesPerField.existsError(touched[0], ...touched.slice(1));
            },
            get: (fieldName: string): string | undefined => {
                const isFieldTouched = isSubmitted || touchedFields.has(fieldName);
                return isFieldTouched ? messagesPerField.get(fieldName) : undefined;
            },
            exists: (fieldName: string): boolean => {
                const isFieldTouched = isSubmitted || touchedFields.has(fieldName);
                return isFieldTouched && messagesPerField.exists(fieldName);
            }
        };
    }, [isSubmitted, touchedFields, messagesPerField]);

    const hasFieldErrors = useMemo(() => {
        return messagesPerField.existsError("password", "password-confirm");
    }, [messagesPerField]);

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={
                !hasFieldErrors && (isSubmitted || isAppInitiatedAction || kcContext.message?.type === "success")
            }
            headerNode={msg("asrActivateTitle")}
        >
            <p className="asrActivateLead">{msg("asrActivateLead")}</p>
            <form
                id="kc-passwd-update-form"
                className={kcClsx("kcFormClass")}
                action={url.loginAction}
                method="post"
                onBlur={e => {
                    let name = (e.target as EventTarget as HTMLInputElement).name;
                    // Map input name to the error key used by Keycloak/Keycloakify
                    if (name === "password-new") {
                        name = "password";
                    }
                    if (name && !touchedFields.has(name)) {
                        setTouchedFields(prev => new Set(prev).add(name));
                    }
                }}
            >
                <div className={kcClsx("kcFormGroupClass")}>
                    <div className={kcClsx("kcLabelWrapperClass")}>
                        <label htmlFor="password-new" className={kcClsx("kcLabelClass")}>
                            {msg("passwordNew")}
                        </label>
                    </div>
                    <div className={kcClsx("kcInputWrapperClass")}>
                        <PasswordWrapper kcClsx={kcClsx} i18n={i18n} passwordInputId="password-new">
                            <input
                                type="password"
                                id="password-new"
                                name="password-new"
                                className={kcClsx("kcInputClass")}
                                autoFocus
                                autoComplete="new-password"
                                aria-invalid={messagesPerFieldDelayed.existsError("password", "password-confirm")}
                            />
                        </PasswordWrapper>

                        {messagesPerFieldDelayed.existsError("password") && (
                            <span
                                id="input-error-password"
                                className={kcClsx("kcInputErrorMessageClass")}
                                aria-live="polite"
                                dangerouslySetInnerHTML={{
                                    __html: kcSanitize(messagesPerFieldDelayed.get("password") ?? "")
                                }}
                            />
                        )}
                    </div>
                </div>

                <div className={kcClsx("kcFormGroupClass")}>
                    <div className={kcClsx("kcLabelWrapperClass")}>
                        <label htmlFor="password-confirm" className={kcClsx("kcLabelClass")}>
                            {msg("passwordConfirm")}
                        </label>
                    </div>
                    <div className={kcClsx("kcInputWrapperClass")}>
                        <PasswordWrapper kcClsx={kcClsx} i18n={i18n} passwordInputId="password-confirm">
                            <input
                                type="password"
                                id="password-confirm"
                                name="password-confirm"
                                className={kcClsx("kcInputClass")}
                                autoComplete="new-password"
                                aria-invalid={messagesPerFieldDelayed.existsError("password", "password-confirm")}
                            />
                        </PasswordWrapper>

                        {messagesPerFieldDelayed.existsError("password-confirm") && (
                            <span
                                id="input-error-password-confirm"
                                className={kcClsx("kcInputErrorMessageClass")}
                                aria-live="polite"
                                dangerouslySetInnerHTML={{
                                    __html: kcSanitize(messagesPerFieldDelayed.get("password-confirm") ?? "")
                                }}
                            />
                        )}
                    </div>
                </div>
                <div className={kcClsx("kcFormGroupClass")}>
                    <LogoutOtherSessions kcClsx={kcClsx} i18n={i18n} />
                    <div id="kc-form-buttons" className={kcClsx("kcFormButtonsClass")}>
                        <input
                            className={kcClsx(
                                "kcButtonClass",
                                "kcButtonPrimaryClass",
                                !isAppInitiatedAction && "kcButtonBlockClass",
                                "kcButtonLargeClass"
                            )}
                            type="submit"
                            value={msgStr("doSubmit")}
                            onClick={() => sessionStorage.setItem("kc-submitted-page", kcContext.pageId)}
                        />
                        {isAppInitiatedAction && (
                            <button
                                className={kcClsx("kcButtonClass", "kcButtonDefaultClass", "kcButtonLargeClass")}
                                type="submit"
                                name="cancel-aia"
                                value="true"
                            >
                                {msg("doCancel")}
                            </button>
                        )}
                    </div>
                </div>
            </form>
        </Template>
    );
}

function LogoutOtherSessions(props: { kcClsx: KcClsx; i18n: I18n }) {
    const { kcClsx, i18n } = props;

    const { msg } = i18n;

    return (
        <div id="kc-form-options" className={kcClsx("kcFormOptionsClass")}>
            <div className={kcClsx("kcFormOptionsWrapperClass")}>
                <div className="checkbox">
                    <label>
                        <input type="checkbox" id="logout-sessions" name="logout-sessions" value="on" defaultChecked={true} />
                        {msg("logoutOtherSessions")}
                    </label>
                </div>
            </div>
        </div>
    );
}

function PasswordWrapper(props: { kcClsx: KcClsx; i18n: I18n; passwordInputId: string; children: JSX.Element }) {
    const { kcClsx, i18n, passwordInputId, children } = props;

    const { msgStr } = i18n;

    const { isPasswordRevealed, toggleIsPasswordRevealed } = useIsPasswordRevealed({ passwordInputId });

    return (
        <div className={kcClsx("kcInputGroup")}>
            {children}
            <button
                type="button"
                className={kcClsx("kcFormPasswordVisibilityButtonClass")}
                aria-label={msgStr(isPasswordRevealed ? "hidePassword" : "showPassword")}
                aria-controls={passwordInputId}
                onClick={toggleIsPasswordRevealed}
            >
                <i className={kcClsx(isPasswordRevealed ? "kcFormPasswordVisibilityIconHide" : "kcFormPasswordVisibilityIconShow")} aria-hidden />
            </button>
        </div>
    );
}
