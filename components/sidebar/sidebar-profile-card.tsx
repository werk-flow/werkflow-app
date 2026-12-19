'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, MessageSquareWarning, Settings, User } from 'lucide-react';
import { useRef, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarLink } from '@/components/sidebar/sidebar-link';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useSignOut } from '@/hooks/use-sign-out';
import { ROLE_LABELS, type OrgRole } from '@/lib/roles';
import { cn } from '@/lib/utils';

function ProfileCardSkeleton() {
  return (
    <div className="flex h-11 items-center gap-2 px-2">
      <Skeleton className="size-7 rounded-full" />
      <Skeleton className="h-8 flex-1" />
    </div>
  );
}

/** The account menu: the settings, the person's own problem reports and the sign-out. */
function ProfileMenu({
  fullName,
  email,
  isSigningOut,
  onNavigate,
  onCloseAutoFocus,
  onSignOut,
}: {
  fullName: string;
  email: string;
  isSigningOut: boolean;
  onNavigate: (href: string) => void;
  onCloseAutoFocus: (event: Event) => void;
  onSignOut: () => void;
}) {
  return (
    <DropdownMenuContent
      align="start"
      alignOffset={8}
      side="top"
      sideOffset={8}
      className="w-56"
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <DropdownMenuLabel className="flex flex-col gap-0.5">
        <span className="truncate font-medium">{fullName}</span>
        <span className="truncate text-xs leading-5 font-normal text-muted-foreground">{email}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onNavigate('/einstellungen')} className="cursor-pointer">
        <Settings className="size-4" />
        Einstellungen
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onNavigate('/meldungen')} className="cursor-pointer">
        <MessageSquareWarning className="size-4" />
        Meine Meldungen
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          onSignOut();
        }}
        disabled={isSigningOut}
        variant="destructive"
        className="cursor-pointer"
      >
        <LogOut className="size-4" />
        {isSigningOut ? 'Abmeldung läuft…' : 'Abmelden'}
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

function profileCaption(fullName: string, role: OrgRole | undefined, isActive: boolean) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-action leading-4 font-semibold text-accent-foreground">{fullName}</p>
      {role && (
        <p className={cn('truncate text-xs', !isActive && 'text-muted-foreground')}>
          {role === 'employee' ? 'Mitarbeiter' : ROLE_LABELS[role]}
        </p>
      )}
    </div>
  );
}

export function SidebarProfileCard({
  role,
  onNavigate,
}: {
  role: OrgRole | undefined;
  onNavigate?: (() => void) | undefined;
}) {
  const { profile, isLoading: profileLoading } = useUserProfile();
  const pathname = usePathname();
  const router = useRouter();
  const { isSigningOut, signOut } = useSignOut();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const closedDrawer = useRef(false);

  if (profileLoading || !profile) {
    return <ProfileCardSkeleton />;
  }

  const fullName = `${profile.firstName} ${profile.lastName}`.trim() || 'Benutzerkonto';
  const initials = `${profile.firstName?.[0] ?? ''}${profile.lastName?.[0] ?? ''}`.trim();
  const isIn = (section: string): boolean => pathname === section || pathname.startsWith(`${section}/`);
  const isActive = isIn('/meldungen') || isMenuOpen;

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
        <DropdownMenuTrigger asChild>
          <PlainButton
            focusAppearance="surface"
            type="button"
            className={cn(
              'flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 text-left hover:bg-hover',
              isActive && 'bg-accent text-accent-foreground',
            )}
            aria-label="Kontomenü öffnen"
          >
            <Avatar className="size-7 shrink-0">
              {profile.avatarUrl ? (
                <AvatarImage src={profile.avatarUrl} alt={`Profilbild von ${fullName}`} />
              ) : null}
              <AvatarFallback className="bg-neutral-soft text-2xs leading-none font-semibold text-neutral-soft-foreground">
                {initials || <User className="size-3.5" />}
              </AvatarFallback>
            </Avatar>

            {profileCaption(fullName, role, isActive)}
          </PlainButton>
        </DropdownMenuTrigger>

        <ProfileMenu
          fullName={fullName}
          email={profile.email}
          isSigningOut={isSigningOut}
          onNavigate={(href) => {
            setIsMenuOpen(false);
            closedDrawer.current = onNavigate !== undefined;
            onNavigate?.();
            router.push(href);
          }}
          onCloseAutoFocus={(event) => {
            // The phone's drawer leaves with this menu and gives the focus back itself.
            if (closedDrawer.current) event.preventDefault();
            closedDrawer.current = false;
          }}
          onSignOut={() => {
            setIsMenuOpen(false);
            void signOut();
          }}
        />
      </DropdownMenu>
      <SidebarLink
        href="/einstellungen"
        onClick={() => onNavigate?.()}
        aria-label="Einstellungen"
        title="Einstellungen"
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-hover',
          isIn('/einstellungen') ? 'bg-accent text-sidebar-primary' : 'text-muted-foreground',
        )}
      >
        <Settings className="size-4" />
      </SidebarLink>
    </div>
  );
}
