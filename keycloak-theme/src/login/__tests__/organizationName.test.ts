import { describe, expect, it } from "vitest";
import { splitOrganizationName } from "../organizationName";

// Pins how the picker reads a minted organisation name (TDR-CORE-0054 §5 and §7): legal name, then the register label.
describe("splitOrganizationName", () => {
    it.each([
        ["North Sea Logistics B.V. (KvK 49158372)", "North Sea Logistics B.V.", "KvK 49158372"],
        ["Antwerp Freight Analytics BV (KBO 0899123456)", "Antwerp Freight Analytics BV", "KBO 0899123456"],
        ["Rheinland Spedition GmbH (EUID DEK1101R.HRB12345)", "Rheinland Spedition GmbH", "EUID DEK1101R.HRB12345"],
        ["Nordwind Fracht GmbH (Hamburg HRB 88221)", "Nordwind Fracht GmbH", "Hamburg HRB 88221"],
        ["Spree Kontor GmbH (Charlottenburg HRB 247469 B)", "Spree Kontor GmbH", "Charlottenburg HRB 247469 B"],
        ["Oder Logistik KG (Frankfurt (Oder) HRA 1234)", "Oder Logistik KG", "Frankfurt (Oder) HRA 1234"],
        ["Nordwind Fracht GmbH (HRB 88221, Amtsgericht Hamburg)", "Nordwind Fracht GmbH", "HRB 88221, Amtsgericht Hamburg"],
        ["Nordwind Fracht GmbH (HRB 88221 · Amtsgericht Hamburg)", "Nordwind Fracht GmbH", "HRB 88221 · Amtsgericht Hamburg"],
        ["Oder Logistik KG (HRA 1234 · Amtsgericht Frankfurt (Oder))", "Oder Logistik KG", "HRA 1234 · Amtsgericht Frankfurt (Oder)"]
    ])("splits %s", (name, legalName, identifier) => {
        expect(splitOrganizationName(name)).toEqual({ legalName, identifier });
    });

    it.each([
        "Acme BV",
        "Internationale Expeditie- en Logistiekdienstverlening Coöperatie U.A. (handelend onder de naam Rijnmond Cargo Services)",
        "VR Bank Logistik GmbH (VR Bank)",
        "ACME (PR 2 Holdings)",
        "(KvK 49158372)"
    ])("keeps %s whole: it ends in no register label", name => {
        expect(splitOrganizationName(name)).toEqual({ legalName: name });
    });
});
