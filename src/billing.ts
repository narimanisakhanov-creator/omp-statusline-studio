import { formatAiuCredits } from "@oh-my-pi/pi-coding-agent/session/aiu-billing";
import { sessionSpend, spendSinceFork } from "@oh-my-pi/pi-coding-agent/session/session-spend";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import type { SymbolSet } from "@oh-my-pi/pi-tui/theme/contract";
import { formatNumber, normalizePremiumRequests } from "@oh-my-pi/pi-utils";

export function costLabel(facts: StatusFacts, symbols: SymbolSet): string | undefined {
	const { usage, usingSubscription, pricingPeriod, forkBaseline, advisorCost: advisor } = facts;
	const total = sessionSpend(usage.cost, usage.subagentCost ?? 0, facts.subagentTreeCost ?? 0, usage.aiu);
	const { own, subagents, aiu } = spendSinceFork(total, forkBaseline);
	const premium = normalizePremiumRequests(usage.premiumRequests);
	const showAmount = own || subagents || pricingPeriod || forkBaseline;
	if (!showAmount && !usingSubscription && !premium && !aiu && !advisor?.cost) return undefined;

	const icon = symbols.icon("subscription");
	const plan = symbols.preset === "nerd" && icon ? `${icon} ` : "S";
	const unit = usingSubscription ? plan : "$";
	const parts: string[] = [];
	if (showAmount) parts.push(`${unit}${own.toFixed(2)}`);
	else if (usingSubscription) parts.push(icon || "(sub)");
	if (subagents) parts.push(`(+${subagents.toFixed(2)})`);
	if (pricingPeriod) parts.push(pricingPeriod === "peak" ? "↑" : "↓");
	if (premium) parts.push(`★ ${formatNumber(premium)}`);
	if (aiu) parts.push(`${formatAiuCredits(aiu, 2)} cr`);
	if (forkBaseline) {
		const held = forkBaseline.own + forkBaseline.subagents;
		const credits = forkBaseline.aiu;
		if (held || credits) {
			const amount = held ? `${unit}${held.toFixed(2)}` : "";
			const meter = credits ? `${formatAiuCredits(credits, 2)} cr` : "";
			parts.push(`[${amount}${held && credits ? " " : ""}${meter}]`);
		}
	}
	if (advisor?.cost) {
		const shared = (showAmount || usingSubscription) && usingSubscription === advisor.usingSubscription;
		const prefix = shared ? "" : advisor.usingSubscription ? plan : "$";
		const amount = `${prefix}${advisor.cost.toFixed(2)}`;
		const mark = symbols.icon("advisor");
		if (parts.length) parts.push("+");
		parts.push(mark && mark !== "(adv)" ? `${mark} ${amount}` : `${amount} (adv)`);
	}
	return parts.join(" ");
}
