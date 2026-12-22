import type { ReactNode } from "react";
import { assistantAvatar } from "../../shared/brand";
import { botColor } from "../../shared/bot-color";
import type { HaloState } from "../../shared/halo-state";
import type { BotSummary } from "../../shared/types";
import { AvatarFace } from "./AvatarFace";
import { Halo } from "./Halo";

/** A bot's avatar (letter, symbol or picture) inside a ring in the bot's own colour. */
export function BotFace({
  bot,
  size,
  state = "idle",
  children,
}: {
  bot: Pick<BotSummary, "slug" | "avatar" | "displayName" | "color">;
  size: number;
  state?: HaloState;
  children?: ReactNode;
}) {
  const avatar = bot.slug === "my-bot" ? assistantAvatar(bot.avatar) : bot.avatar;
  return (
    <span className="bot-face" style={{ width: size, height: size }}>
      <Halo size={size} color={botColor(bot.slug, bot.color)} state={state}>
        <AvatarFace value={avatar} name={bot.displayName} />
      </Halo>
      {children}
    </span>
  );
}
