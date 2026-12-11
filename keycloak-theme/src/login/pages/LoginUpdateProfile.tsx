import { useState, useMemo, useEffect, useRef } from "react";
import type { ComponentType } from "react";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { UserProfileFormFieldsProps } from "keycloakify/login/UserProfileFormFieldsProps";
import { getKcClsx } from "keycloakify/login/lib/kcClsx";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";

export default function LoginUpdateProfile(
    props: PageProps<Extract<KcContext, { pageId: "login-update-profile.ftl" | "idp-review-user-profile.ftl" }>, I18n> & {
        UserProfileFormFields: ComponentType<
            UserProfileFormFieldsProps & Pick<PageProps<KcContext, I18n>, "doUseDefaultCss" | "classes">
        >;
        doMakeUserConfirmPassword: boolean;
    }
) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes, UserProfileFormFields, doMakeUserConfirmPassword } = props;

    const { kcClsx } = getKcClsx({
        doUseDefaultCss,
        classes
    });

    const { msg, msgStr } = i18n;

    const { url, messagesPerField, isAppInitiatedAction } = kcContext;

    const touchedFields = useRef(new Set<string>());
    const [isSubmitted, setIsSubmitted] = useState(false);
    const isSubmittedRef = useRef(false);
    isSubmittedRef.current = isSubmitted;

    useEffect(() => {
        if (sessionStorage.getItem("kc-submitted-page") === kcContext.pageId) {
            setIsSubmitted(true);
            sessionStorage.removeItem("kc-submitted-page");
        }
    }, [kcContext.pageId]);

    /**
     * Suppression logic for field-level errors (COMP-714, COMP-683, COMP-683 follow-up): hide
     * validation messages until the user has interacted with the specific field or a submission
     * has occurred. Keycloak otherwise pre-validates empty required profile fields on the first
     * load of the UPDATE_PROFILE action, surfacing confusing red errors before the applicant has
     * typed a single character. We track submission via sessionStorage to ensure errors are shown
     * immediately after a failed POST (which reloads the page), but stay hidden on the initial GET.
     */
    const messagesPerFieldDelayed = useMemo(() => {
        return {
            ...messagesPerField,
            existsError: (fieldName: string, ...otherFieldNames: string[]): boolean => {
                if (isSubmittedRef.current) {
                    return messagesPerField.existsError(fieldName, ...otherFieldNames);
                }
                const touched = [fieldName, ...otherFieldNames].filter(name =>
                    touchedFields.current.has(name)
                );
                return touched.length > 0 && messagesPerField.existsError(touched[0], ...touched.slice(1));
            },
            get: (fieldName: string): string | undefined => {
                const isFieldTouched = isSubmittedRef.current || touchedFields.current.has(fieldName);
                return isFieldTouched ? messagesPerField.get(fieldName) : undefined;
            },
            exists: (fieldName: string): boolean => {
                const isFieldTouched = isSubmittedRef.current || touchedFields.current.has(fieldName);
                return isFieldTouched && messagesPerField.exists(fieldName);
            }
        };
    }, [messagesPerField]);

    const hasFieldErrors = useMemo(() => {
        const attributeHasError =
            (kcContext as { profile?: { attributes?: { name: string }[] } }).profile?.attributes?.some(attr =>
                messagesPerField.existsError(attr.name)
            ) ?? false;
        const passwordHasError = messagesPerField.existsError("password", "password-confirm");
        return attributeHasError || passwordHasError;
    }, [kcContext, messagesPerField]);

    const kcContextForFields = useMemo(
        () => ({
            ...kcContext,
            messagesPerField: messagesPerFieldDelayed
        }),
        [kcContext, messagesPerFieldDelayed]
    );

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={
                !hasFieldErrors && (isSubmitted || isAppInitiatedAction || kcContext.message?.type === "success")
            }
            headerNode={msg("loginProfileTitle")}
        >
            <form
                id="kc-update-profile-form"
                className={kcClsx("kcFormClass")}
                action={url.loginAction}
                method="post"
                onBlurCapture={e => {
                    let name = (e.target as EventTarget as HTMLInputElement).name;
                    if (name === "password-new") {
                        name = "password";
                    }
                    if (name) {
                        touchedFields.current.add(name);
                    }
                }}
            >
                <UserProfileFormFields
                    kcContext={kcContextForFields}
                    onIsFormSubmittableValueChange={() => {}}
                    i18n={i18n}
                    kcClsx={kcClsx}
                    doUseDefaultCss={doUseDefaultCss}
                    classes={classes}
                    doMakeUserConfirmPassword={doMakeUserConfirmPassword}
                />

                <div className={kcClsx("kcFormGroupClass")}>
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
