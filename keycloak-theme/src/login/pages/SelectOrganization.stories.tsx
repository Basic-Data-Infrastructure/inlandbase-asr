import type { Meta, StoryObj } from "@storybook/react";
import { createKcPageStory } from "../KcPageStory";

const { KcPageStory } = createKcPageStory({ pageId: "select-organization.ftl" });

const meta = {
    title: "login/select-organization.ftl",
    component: KcPageStory
} satisfies Meta<typeof KcPageStory>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: () => <KcPageStory />
};

/** A name that fits on one line: the button keeps its single-line height, label centred. */
export const ShortName: Story = {
    render: () => <KcPageStory kcContext={{ user: { organizations: [{ alias: "acme", name: "Acme Logistics BV" }] } }} />
};

/**
 * A name long enough for three lines or more, beside a short one: it wraps to two lines inside the
 * border and ends in an ellipsis; hovering shows the full name.
 */
export const LongName: Story = {
    render: () => (
        <KcPageStory
            kcContext={{
                user: {
                    organizations: [
                        { alias: "acme", name: "Acme Logistics BV" },
                        {
                            alias: "long-name",
                            name: "Internationale Expeditie- en Logistiekdienstverlening Rotterdam-Antwerpen-Duisburg Coöperatie U.A. (handelend onder de naam Rijnmond Cargo Services)"
                        }
                    ]
                }
            }}
        />
    )
};

/** A German name carrying an EUID, which has no break opportunity of its own: it still stays inside the border. */
export const GermanEuidName: Story = {
    render: () => (
        <KcPageStory
            kcContext={{
                user: {
                    organizations: [
                        { alias: "rheinland", name: "Rheinland Spedition GmbH (EUID DEK1101R.HRB12345)" },
                        { alias: "euid-only", name: "DEK1101R.HRB12345DEK1101R.HRB67890DEK1101R.HRB24680" }
                    ]
                }
            }}
        />
    )
};

// --- German participants -----------------------------------------------------------------------------
// The same five organisations under each German label option: one NL and one BE participant, two German
// ones with the same legal name (the case the identifier is there for), and a long German name. Each name
// is what the ASR would mint at admission, "<legal name> (<primary identifier label>)" (TDR-CORE-0054).

type GermanLabel = (court: string, type: string, number: string, euid: string) => string;

const germanParticipants = (label: GermanLabel) => ({
    user: {
        organizations: [
            { alias: "participant-nl", name: "North Sea Logistics B.V. (KvK 49158372)" },
            { alias: "participant-be", name: "Antwerp Freight Analytics BV (KBO 0899123456)" },
            { alias: "participant-de-hamburg", name: `Nordwind Fracht GmbH (${label("Hamburg", "HRB", "88221", "DEK1101R.HRB88221")})` },
            { alias: "participant-de-bremen", name: `Nordwind Fracht GmbH (${label("Bremen", "HRB", "31790", "DEH1101.HRB31790")})` },
            {
                alias: "participant-de-long",
                name: `Spedition Müller & Söhne Internationale Logistik GmbH & Co. KG (${label("Frankfurt am Main", "HRA", "51234", "DEM1201.HRA51234")})`
            }
        ]
    }
});

/** Today: the EUID the entry is stored as. Unique, but not how a German reads a register entry. */
export const GermanLabelEuid: Story = {
    name: "German label — EUID (today)",
    render: () => <KcPageStory kcContext={germanParticipants((_court, _type, _number, euid) => `EUID ${euid}`)} />
};

const courtFirst: GermanLabel = (court, type, number) => `${court} ${type} ${number}`;

/** Court first, then type and number, the way the register and the app's own messages write it (proposal). */
export const GermanLabelCourtFirst: Story = {
    name: "German label — court first (proposal)",
    render: () => <KcPageStory kcContext={germanParticipants(courtFirst)} />
};

/** Type and number first, then the full court, as a letterhead or Impressum writes it. */
export const GermanLabelAmtsgericht: Story = {
    name: "German label — HRB · Amtsgericht",
    render: () => <KcPageStory kcContext={germanParticipants((court, type, number) => `${type} ${number} · Amtsgericht ${court}`)} />
};

/** The proposal on a phone: the identifier line stays whole while the long legal name clamps. */
export const GermanLabelCourtFirstMobile: Story = {
    name: "German label — court first (proposal), mobile",
    parameters: {
        viewport: {
            viewports: { phone: { name: "Phone (390)", styles: { width: "390px", height: "844px" }, type: "mobile" } },
            defaultViewport: "phone"
        }
    },
    render: () => <KcPageStory kcContext={germanParticipants(courtFirst)} />
};
