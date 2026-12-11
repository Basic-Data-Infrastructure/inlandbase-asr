<#--
  This file has been claimed for ownership from @keycloakify/email-native version 260007.0.0.
  To relinquish ownership and restore this file to its original content, run the following command:
  
  $ npx keycloakify own --path "email/html/org-invite.ftl" --revert
-->

<#-- The organisation name and the invitee's first and last name are supplied by a user: see asText in template.ftl. -->
<#assign organizationNameSlot = "ASR-ORGANIZATION-NAME-SLOT">
<#assign firstNameSlot = "ASR-FIRST-NAME-SLOT">
<#assign lastNameSlot = "ASR-LAST-NAME-SLOT">
<#import "template.ftl" as layout>
<@layout.emailLayout>
<#if firstName?? && lastName??>
    ${kcSanitize(msg("orgInviteBodyPersonalizedHtml", link, linkExpiration, realmName, organizationNameSlot, linkExpirationFormatter(linkExpiration), firstNameSlot, lastNameSlot))?replace(organizationNameSlot, layout.asText(organization.name))?replace(firstNameSlot, layout.asText(firstName))?replace(lastNameSlot, layout.asText(lastName))?no_esc}
<#else>
    ${kcSanitize(msg("orgInviteBodyHtml", link, linkExpiration, realmName, organizationNameSlot, linkExpirationFormatter(linkExpiration)))?replace(organizationNameSlot, layout.asText(organization.name))?no_esc}
</#if>
</@layout.emailLayout>
