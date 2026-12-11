<#--
  This file has been claimed for ownership from @keycloakify/email-native version 260007.0.0.
  To relinquish ownership and restore this file to its original content, run the following command:
  
  $ npx keycloakify own --path "email/html/identity-provider-link.ftl" --revert
-->

<#-- The identity provider's username is supplied by a user: see asText in template.ftl. -->
<#assign slot = "ASR-USERNAME-SLOT">
<#import "template.ftl" as layout>
<@layout.emailLayout>
${kcSanitize(msg("identityProviderLinkBodyHtml", identityProviderDisplayName, realmName, slot, link, linkExpiration, linkExpirationFormatter(linkExpiration)))?replace(slot, layout.asText(identityProviderContext.username))?no_esc}
</@layout.emailLayout>
