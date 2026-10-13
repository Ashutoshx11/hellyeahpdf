"use client"

import { ResearchBentoGrid } from "@/components/ui/research-bento-grid"
import { Users, UserPlus } from "lucide-react"

export function CollaborateSharePage() {
  return (
    <div className="relative flex min-h-full flex-col overflow-hidden">
      <ResearchBentoGrid
        className="min-h-[600px] flex-1"
        userLabel="You"
        collaboratorLabel="Guest"
        autoPlay={true}
        copy={{
          showcaseTitle: "Collaborate in real-time",
          showcaseDescription: "Work together on documents with your team. See changes as they happen and stay in sync.",
          pricingTitle: <>Share PDFs.<br />Edit together.</>,
          pricingDescription: "Open any PDF and invite others to view, comment, or sign. Changes sync instantly across all collaborators.",
          pauseTitle: <>Your session.<br />Your control.</>,
          activeDescription: "Session is active. Share your room code to let others join and collaborate.",
          pausedDescription: "Session paused. Resume when you're ready to continue collaborating.",
        }}
        actionButtons={
          <>
            <button className="sidebar-cta flex h-12 flex-1 select-none items-center justify-center gap-2.5 rounded-xl px-6 text-[15px] font-semibold text-white transition-none">
              <Users className="size-5" />
              Start session
            </button>
            <button className="sidebar-cta flex h-12 flex-1 select-none items-center justify-center gap-2.5 rounded-xl px-6 text-[15px] font-semibold text-white transition-none">
              <UserPlus className="size-5" />
              Join session
            </button>
          </>
        }
      />
    </div>
  )
}
