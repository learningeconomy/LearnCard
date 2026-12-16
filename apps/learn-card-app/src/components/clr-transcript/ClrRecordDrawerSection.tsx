import React from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { chevronDownOutline } from 'learn-card-base/icons/ionicons';

export const ClrRecordDrawerSection = ({
    title,
    children,
    defaultOpen = true,
    flushBodyTop = false,
}: {
    title: string;
    children: React.ReactNode;
    defaultOpen?: boolean;
    flushBodyTop?: boolean;
}) => (
    <details open={defaultOpen} className="group mt-2 border-t border-grayscale-300">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl py-3 text-lg font-semibold leading-snug text-grayscale-900 focus-visible:outline-2 focus-visible:outline-emerald-600 [&::-webkit-details-marker]:hidden">
            {title}
            <AppIcon
                aria-hidden="true"
                icon={chevronDownOutline}
                className="size-5 shrink-0 text-grayscale-700 group-not-open:-rotate-90 rtl:group-not-open:rotate-90 motion-safe:transition-transform"
            />
        </summary>
        <div className={flushBodyTop ? 'pb-3' : 'pb-3 pt-2'}>{children}</div>
    </details>
);
