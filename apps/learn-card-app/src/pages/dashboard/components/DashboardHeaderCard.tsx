import React from 'react';
import { User } from 'lucide-react';

import * as m from '../../../paraglide/messages.js';

import { SkeletonBlock } from 'learn-card-base/components/skeleton/SkeletonBlock';

import { getTimeOfDay } from '../helpers/greeting';

type DashboardHeaderCardProps = {
    brandName: string;
    displayName: string;
    profileImage: string;
    heroImage?: string;
    profileRole?: string;
    shortBio?: string;
    professionalTitle?: string;
    onAvatarClick?: () => void;
    /** Hover, focus, or press start on the avatar, before the click: a chance to prefetch. */
    onAvatarIntent?: () => void;
    onNotificationsClick?: () => void;
    unreadCount?: number;
    qrCodeAction?: React.ReactNode;
    roleSwitcher?: React.ReactNode;
    /** The signed-in user's profile hasn't loaded yet, so the avatar and name are placeholders. */
    profileLoading?: boolean;
};

const getInitials = (name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) return '?';
    const parts = trimmed.split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const capitalize = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return '';
    return trimmed[0].toUpperCase() + trimmed.slice(1);
};

type Descriptor = { text: string; emphasis: boolean } | null;

const resolveDescriptor = (professionalTitle?: string, shortBio?: string): Descriptor => {
    const title = professionalTitle?.trim();
    if (title) return { text: title, emphasis: true };
    const bio = shortBio?.trim();
    if (bio) return { text: bio, emphasis: false };
    return null;
};

const DashboardHeaderCard: React.FC<DashboardHeaderCardProps> = ({
    brandName,
    displayName,
    profileImage,
    heroImage,
    profileRole,
    shortBio,
    professionalTitle,
    onAvatarClick,
    onAvatarIntent,
    onNotificationsClick,
    unreadCount = 0,
    qrCodeAction,
    roleSwitcher,
    profileLoading = false,
}) => {
    const initials = getInitials(displayName);
    const timeOfDay = getTimeOfDay();
    const greeting =
        timeOfDay === 'morning'
            ? m['dashboard.header.greetMorn']()
            : timeOfDay === 'afternoon'
              ? m['dashboard.header.greetAft']()
              : m['dashboard.header.greetEve']();
    const hasUnread = (unreadCount ?? 0) > 0 && Boolean(onNotificationsClick);
    const descriptor = resolveDescriptor(professionalTitle, shortBio);
    const roleFallback = profileRole?.trim() ? capitalize(profileRole) : null;

    const [imageFailed, setImageFailed] = React.useState(false);

    React.useEffect(() => {
        setImageFailed(false);
    }, [profileImage]);

    const hasName = displayName.trim().length > 0;

    const initialsAvatar = (
        <div className="w-[60px] h-[60px] rounded-full bg-grayscale-100 border-2 border-white shadow-soft-bottom flex items-center justify-center text-grayscale-700 font-semibold text-lg">
            {hasName ? (
                initials
            ) : (
                <User className="w-7 h-7 text-grayscale-400" strokeWidth={1.75} />
            )}
        </div>
    );

    const avatar = profileLoading ? (
        <SkeletonBlock className="w-[60px] h-[60px] rounded-full border-2 border-white shadow-soft-bottom" />
    ) : profileImage && !imageFailed ? (
        <img
            src={profileImage}
            alt={displayName || m['dashboard.header.profileAlt']()}
            onError={() => setImageFailed(true)}
            className="w-[60px] h-[60px] rounded-full object-cover border-2 border-white shadow-soft-bottom bg-grayscale-100"
        />
    ) : (
        initialsAvatar
    );

    const descriptorRoleContent =
        descriptor || roleSwitcher || roleFallback ? (
            <div className="flex items-center gap-2 min-w-0 pe-12 desktop:pe-0 desktop:ms-[76px]">
                {descriptor && (
                    <p
                        className={`min-w-0 truncate text-sm leading-snug ${
                            descriptor.emphasis
                                ? 'font-medium text-grayscale-700'
                                : 'text-grayscale-600'
                        }`}
                    >
                        {descriptor.text}
                    </p>
                )}
                {(roleSwitcher || roleFallback) && (
                    <div className="shrink-0 mt-2">
                        {roleSwitcher ??
                            (roleFallback && (
                                <span className="inline-flex px-2 py-0.5 rounded-full bg-grayscale-100 text-grayscale-700 text-xs font-medium">
                                    {roleFallback}
                                </span>
                            ))}
                    </div>
                )}
            </div>
        ) : null;

    return (
        <section className="relative bg-white rounded-[20px] shadow-soft-bottom border border-grayscale-200 animate-fade-in-up overflow-hidden">
            {heroImage && (
                <div
                    className="absolute inset-x-0 top-0 h-[100px] pointer-events-none"
                    style={{
                        backgroundImage: `url(${heroImage})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                    }}
                >
                    <div className="absolute inset-0 bg-linear-to-b/srgb from-white/30 via-white/70 to-white" />
                </div>
            )}

            <div className="relative p-2.5">
                <div className="flex items-center gap-4">
                    <div className="shrink-0 relative">
                        {onAvatarClick && !profileLoading ? (
                            <button
                                type="button"
                                onClick={onAvatarClick}
                                onPointerEnter={onAvatarIntent}
                                onFocus={onAvatarIntent}
                                onPointerDown={onAvatarIntent}
                                onTouchStart={onAvatarIntent}
                                aria-label={m['dashboard.header.avatarAria']({ brand: brandName })}
                                className="rounded-full active:scale-[0.97] transition-transform focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                {avatar}
                            </button>
                        ) : (
                            avatar
                        )}

                        {hasUnread && (
                            <button
                                type="button"
                                onClick={onNotificationsClick}
                                aria-label={
                                    unreadCount === 1
                                        ? m['dashboard.header.alertOne']({ count: unreadCount })
                                        : m['dashboard.header.alertMany']({
                                              count: unreadCount > 99 ? '99+' : unreadCount,
                                          })
                                }
                                className="absolute top-0 right-0 flex items-center justify-center rounded-full active:scale-90 transition-transform focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <span className="absolute inline-flex h-3.5 w-3.5 rounded-full bg-red-500 opacity-60 animate-ping" />
                                <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-red-500 border-2 border-white shadow-soft-bottom" />
                            </button>
                        )}
                    </div>

                    <div className="flex-1 min-w-0 desktop:pe-12">
                        <p className="text-sm text-grayscale-600 leading-tight">{greeting}</p>
                        {profileLoading ? (
                            <h1 aria-busy="true" className="py-[3px]">
                                <SkeletonBlock className="h-[20px] w-40 max-w-full rounded-md" />
                            </h1>
                        ) : (
                            <h1 className="text-xl font-semibold text-grayscale-900 leading-tight truncate">
                                {displayName || m['dashboard.header.welcome']()}
                            </h1>
                        )}
                    </div>
                </div>
                {descriptorRoleContent}
                {qrCodeAction && (
                    <div className="absolute bottom-3 inset-e-3 desktop:bottom-auto desktop:top-3">
                        {qrCodeAction}
                    </div>
                )}
            </div>
        </section>
    );
};

export default DashboardHeaderCard;
