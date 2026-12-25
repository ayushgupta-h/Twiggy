"use client";

import { TWIGGY_TICKER_ITEMS } from "@/src/data/twiggy-landing-data";
import { SauceBand } from "./WaveEdge";
import { Sparkle } from "./Sparkle";

function Row() {
  return (
    <div className="flex shrink-0 items-center">
      {TWIGGY_TICKER_ITEMS.map((item) => (
        <span key={item} className="flex shrink-0 items-center">
          <span className="font-display px-5 text-[15px] tracking-[0.06em] text-[color:var(--cream)] md:px-7 md:text-[19px]">
            {item}
          </span>
          <Sparkle size={14} color="var(--yellow)" />
        </span>
      ))}
    </div>
  );
}

export default function Ticker() {
  return (
    <div className="ticker-hover relative select-none" aria-hidden="true">
      <SauceBand />
      <div className="absolute inset-x-0 top-[23px] flex h-[36px] items-center overflow-hidden md:top-[39px] md:h-[60px]">
        <div className="marquee-track flex w-max">
          <Row />
          <Row />
        </div>
      </div>
    </div>
  );
}
