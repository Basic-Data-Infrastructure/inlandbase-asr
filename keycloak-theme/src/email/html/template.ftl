<#--
  This file has been claimed for ownership from @keycloakify/email-native version 260007.0.0.
  To relinquish ownership and restore this file to its original content, run the following command:

  $ npx keycloakify own --path "email/html/template.ftl" --revert
-->

<#--
  ASR Association-register branded email layout (COMP-257), styled to the portal's
  "mails" prototype frames: a light card on a muted canvas with the accent-diamond
  register wordmark, matching the set-password/activation login screen. All styling is
  inline for mail-client compatibility.
-->
<#--
  A value a user supplied reaches the inbox as text through asText. Escaping before kcSanitize does not hold:
  Keycloak's kcSanitize decodes HTML entities before it sanitizes, and it keeps safe HTML such as <a href>. So a
  mail builds and sanitizes its message around a placeholder (an ASR-*-SLOT), and replaces the placeholder with
  asText(value) after. Placeholders are replaced one after another, so asText also writes each hyphen as &#45;:
  every placeholder contains a hyphen, so no inserted value can contain a later placeholder and be overwritten by it.
-->
<#function asText value>
    <#return value?esc?markup_string?replace("-", "&#45;")>
</#function>
<#-- `footer` replaces the generic automated-message line, so a mail can say why this recipient got it. -->
<#-- `preheader` is the hidden inbox-preview line the drop gives every mail. -->
<#macro emailLayout footer="" preheader="">
<html lang="${locale}">
<body style="margin:0; padding:0; background:#eef0f5; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; color:#1c1e26;">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#eef0f5;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f5; padding:32px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px; width:100%; background:#ffffff; border:1px solid #d9dce5; border-radius:16px; overflow:hidden;">
          <tr>
            <td style="padding:22px 32px; border-bottom:1px solid #eceef2;">
              <span style="display:inline-block; width:12px; height:12px; background:#2f3ee0; transform:rotate(45deg); vertical-align:middle; margin-right:10px;"></span>
              <span style="font-size:16px; font-weight:700; letter-spacing:-0.01em; vertical-align:middle; color:#1c1e26;">${msg("asrEmailBrandName")}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 32px 32px; font-size:15px; line-height:1.6; color:#3a3d49;">
              <#nested>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 26px 32px; font-size:12px; line-height:1.6; color:#8a8e9c; background:#f7f8fa; border-top:1px solid #eceef2;">
              <p style="margin:0 0 10px 0;">${footer?has_content?then(footer, msg("asrEmailAutomatedMessage"))}</p>
              <#assign privacyUrl = (properties.asrMailFooterPrivacyUrl!"")?trim>
              <#assign contactUrl = (properties.asrMailFooterContactUrl!"")?trim>
              <#assign postalAddress = (properties.asrMailFooterAddress!"")?trim>
              <p style="margin:0 0 12px 0;">${msg("asrEmailFooterNetwork")}<#if postalAddress?has_content> &middot; ${postalAddress}</#if></p>
              <#if privacyUrl?has_content || contactUrl?has_content>
              <p style="margin:0;"><#if privacyUrl?has_content><a href="${privacyUrl}" style="color:#667085; text-decoration:underline;">${msg("asrEmailFooterPrivacy")}</a></#if><#if privacyUrl?has_content && contactUrl?has_content> &nbsp;&nbsp; </#if><#if contactUrl?has_content><a href="${contactUrl}" style="color:#667085; text-decoration:underline;">${msg("asrEmailFooterContact")}</a></#if></p>
              </#if>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
</#macro>
