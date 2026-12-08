import { followIdeaAction } from "@/actions/signals";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import type { IdeaRow } from "@/lib/signals/queries";
import { DIRECTION_LABEL, DURATION_LABEL, MIN_STAKE_USD, type DurationSeconds } from "@/lib/trades/labels";
import { cn } from "@/lib/utils";

export function TradeIdeaCard({ idea }: { idea: IdeaRow }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5" data-testid={`idea-${idea.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            {idea.symbol} <span className={cn("ml-1", idea.direction === "BUY" ? "text-emerald-400" : "text-destructive")}>{DIRECTION_LABEL[idea.direction]}</span>
          </h3>
          <p className="text-xs text-muted-foreground">{idea.name} · {idea.planName}</p>
        </div>
        <p className="text-xs text-muted-foreground">Until {idea.expiresAt.toISOString().slice(0, 16).replace("T", " ")}</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <div><dt className="text-muted-foreground">Leverage</dt><dd className="font-medium">x{idea.leverage}</dd></div>
        <div><dt className="text-muted-foreground">Duration</dt><dd className="font-medium">{DURATION_LABEL[idea.durationSeconds as DurationSeconds] ?? `${idea.durationSeconds}s`}</dd></div>
        <div><dt className="text-muted-foreground">Take profit</dt><dd className="font-medium">{idea.takeProfit ?? "-"}</dd></div>
        <div><dt className="text-muted-foreground">Stop loss</dt><dd className="font-medium">{idea.stopLoss ?? "-"}</dd></div>
      </dl>
      {idea.note && <p className="mt-3 text-sm text-muted-foreground">{idea.note}</p>}
      <ActionForm action={followIdeaAction} submitLabel="Trade this idea" resetOnSuccess={false} className="mt-4" testId={`follow-${idea.id}`} toast={{ title: "Trade opened" }} celebrate={{ title: "Trade opened", description: `${idea.symbol} ${DIRECTION_LABEL[idea.direction]} from ${idea.planName}.` }}>
        <input type="hidden" name="ideaId" value={idea.id} />
        <TextField label="Stake" name="stake" inputMode="decimal" autoComplete="off" placeholder={`Minimum ${MIN_STAKE_USD}`} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
      </ActionForm>
    </section>
  );
}
