<#--
  This file has been claimed for ownership from @keycloakify/email-native version 260007.0.0.
  To relinquish ownership and restore this file to its original content, run the following command:
  
  $ npx keycloakify own --path "email/html/email-update-confirmation.ftl" --revert
-->

<#-- The new email address is supplied by a user: see asText in template.ftl. -->
<#assign slot = "ASR-NEW-EMAIL-SLOT">
<#import "template.ftl" as layout>
<@layout.emailLayout>
${kcSanitize(msg("emailUpdateConfirmationBodyHtml",link, slot, realmName, linkExpirationFormatter(linkExpiration)))?replace(slot, layout.asText(newEmail))?no_esc}
</@layout.emailLayout>
