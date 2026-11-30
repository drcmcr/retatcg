import { ScreenTransition } from "@/components/ScreenTransition";

export default function Template({ children }: { children: React.ReactNode }) {
  return <ScreenTransition>{children}</ScreenTransition>;
}
