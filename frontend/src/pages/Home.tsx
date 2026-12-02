import { useEffect } from "react";

import { useLive } from "../api/live";
import { Link, useLocation } from "../app/navigation";
import { ClusterCard, HardwarePanel, useStatus } from "../components/ClusterCards";
import { ClusterNow } from "../components/ClusterNow";
import { FolderIcon, ServerIcon } from "../components/icons";
import { JobsPanel } from "../components/JobsPanel";
import { Card } from "../components/ui/Card";
import { Notice } from "../components/ui/Notice";

const QUICK = [
  { href: "/files", label: "Upload files", icon: <FolderIcon /> },
  { href: "/services", label: "Notebooks and services", icon: <ServerIcon /> },
] as const;

/** The dashboard: the cluster now; jobs beside the hardware, health and shortcuts. */
export function Home() {
  const { cluster } = useLive();
  const status = useStatus();
  const { hash } = useLocation();

  // /usage/hardware (#hardware), /usage/cluster (#cluster-now), /jobs (#jobs) and /notify (#notify)
  // land on their section of this page.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);

  return (
    <div className="space-y-6">
      {cluster?.maintenance && <Notice>{cluster.maintenance}</Notice>}
      <ClusterNow />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div id="jobs" className="scroll-mt-20 lg:col-span-2"><JobsPanel /></div>
        <div className="space-y-6">
          <div id="hardware" className="scroll-mt-20"><HardwarePanel cluster={cluster} /></div>
          <div id="cluster" className="scroll-mt-20"><ClusterCard status={status} /></div>
          <Card title="Quick links">
            <nav aria-label="Quick links" className="-my-1 flex flex-col divide-y divide-border">
              {QUICK.map(({ href, label, icon }) => (
                <Link key={href} href={href}
                      className="flex items-center gap-2.5 py-2.5 text-md text-text hover:text-accent [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-text-dim">
                  {icon}{label}
                </Link>
              ))}
            </nav>
          </Card>
        </div>
      </div>
    </div>
  );
}
