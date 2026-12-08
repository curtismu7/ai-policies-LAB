export const ALLOWED = "Read my booking safely and explain every check.";
export const HELD = "Request my rebooking. If it needs a person, show the reference and wait for approval.";
export const REFUSED = "Try the refused security action and explain why an approval cannot lift it.";

// AirGuard is this lab's fictional airline. Every action selects a named evaluation in the lab;
// prices, flight details and booking replies here are teaching content, not a booking service.
export const site = {
  nav: [{ label: "My booking", prompt: ALLOWED }, { label: "Change a booking", prompt: HELD }],
  hero: { title: "Your travel, checked before it changes", blurb: "Ask the AirGuard assistant to look at a booking, request a rebooking, or see why a policy refuses an action. This is a lab, not an airline booking service." },
  section: "A safe action, a human decision, or a clear refusal",
  cards: [
    { id: "booking", title: "Read a booking", sub: "See each policy layer the agent's request passes.", cta: "Check my booking", prompt: ALLOWED },
    { id: "rebooking", title: "Request a rebooking", sub: "A change waits for a different approver, with an expiry.", cta: "Request approval", prompt: HELD },
    { id: "policy", title: "A boundary that stays firm", sub: "An approval cannot lift a hard policy refusal.", cta: "Understand a refusal", prompt: REFUSED },
  ],
  trips: { title: "Ready to try a policy decision?", blurb: "Choose a named teaching case in the assistant; free text is not interpreted as permission to run a tool.", cta: "Run the teaching example", prompt: ALLOWED },
  fine: "AirGuard Airlines is fictional. No flights, prices, bookings, travellers, tickets, identity provider or external gateway are used by the consumer assistant. Live runs this lab's own local engine; the separate Privilege gateway check is explicit.",
  assistant: "AirGuard assistant",
  story: { header: "An AI agent, a policy boundary and a human decision", lead: "Follow one named agent request through the local policy engine. Real holds are never answered automatically." },
};
