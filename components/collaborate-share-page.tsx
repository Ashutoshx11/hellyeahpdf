"use client"

import { Button } from "@/components/ui/button"
import { ResearchBentoGrid } from "@/components/ui/research-bento-grid"
import { Users, UserPlus } from "lucide-react"

export function CollaborateSharePage() {
  return (
    <div className="relative flex min-h-full flex-col overflow-hidden">
      {/* Bento Grid Hero Section */}
      <div className="relative flex-1">
        <ResearchBentoGrid
          className="min-h-[600px]"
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
        />
        
        {/* Overlay with action buttons */}
        <div className="absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[#eeeeeb] via-[#eeeeeb]/80 to-transparent pb-8 pt-20 dark:from-[#020202] dark:via-[#020202]/80">
          <div className="ml-4 flex max-w-xl flex-col items-center gap-4 px-4 sm:ml-6 sm:flex-row sm:justify-start sm:gap-6 lg:ml-8">
            <Button
              size="lg"
              className="w-full rounded-full bg-[#edff00] px-8 py-6 text-base font-semibold text-black shadow-[0_8px_24px_rgba(237,255,0,0.25)] transition-all hover:bg-[#d4e600] hover:shadow-[0_12px_32px_rgba(237,255,0,0.35)] sm:w-auto"
            >
              <Users className="mr-2 size-5" />
              Start your own session
              <span className="ml-2">→</span>
            </Button>

            <Button
              size="lg"
              variant="outline"
              className="w-full rounded-full border-zinc-300 bg-white/80 px-8 py-6 text-base font-semibold text-zinc-900 backdrop-blur-sm transition-all hover:border-zinc-400 hover:bg-white sm:w-auto dark:border-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-100 dark:hover:border-zinc-600 dark:hover:bg-zinc-900"
            >
              <UserPlus className="mr-2 size-5" />
              Join a session
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
