import { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, CalendarCheck, CalendarDays, CalendarSearch,
  Mic, MicOff, Moon, Plus, Settings as Cog, Sun,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import EventEditor from './components/EventEditor';
import Assistant from './pages/Assistant';
import CalendarPage from './pages/CalendarPage';
import Dashboard from './pages/Dashboard';
import EventsList from './pages/EventsList';
import Reminders from './pages/Reminders';
import SettingsPage from './pages/Settings';
import { useStore } from './store';

const GROUPS = [
  ['', [['/', 'Home', CalendarDays], ['/assistant', 'Assistant', Mic]]],
  ['Lists', [['/upcoming', 'Upcoming', CalendarSearch], ['/completed', 'Completed', CalendarCheck], ['/reminders', 'Reminders', Bell]]],
] as const;

export default function App() {
  const { settings, saveSettings, voice, connected, editor, openEditor } = useStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => window.cally?.onNavigate((path) => navigate(path)), [navigate]);

  const micOn = settings?.microphone_enabled ?? true;
  const light = settings?.theme === 'light';
  const status = !connected ? 'Reconnecting…'
    : !micOn ? 'Microphone off'
    : voice.wake_active ? 'Listening for “Hey Buddy”' : 'Wake word inactive';
  const title = [...GROUPS.flatMap(([, items]) => [...items]), ['/settings', 'Settings', Cog] as const]
    .find(([to]) => to === pathname)?.[1];

  const item = ([to, label, Icon]: readonly [string, string, typeof Cog]) => (
    <SidebarMenuItem key={to}>
      <SidebarMenuButton asChild isActive={pathname === to} tooltip={label}>
        <NavLink to={to} end><Icon /><span>{label}</span></NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  return (
    <SidebarProvider className="h-svh">
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="flex h-8 items-center px-2 text-sm font-semibold tracking-tight group-data-[collapsible=icon]:hidden">Buddy</div>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton variant="outline" tooltip="New event" onClick={() => openEditor({})}>
                <Plus /><span>New event</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          {GROUPS.map(([label, items]) => (
            <SidebarGroup key={label}>
              {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
              <SidebarGroupContent><SidebarMenu>{items.map(item)}</SidebarMenu></SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter><SidebarMenu>{item(['/settings', 'Settings', Cog])}</SidebarMenu></SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0 overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <span className="text-sm font-medium">{title}</span>
          <span className="ml-auto text-xs text-muted-foreground" role="status">{status}</span>
          <Button variant="ghost" size="icon-sm" aria-label={micOn ? 'Turn microphone off' : 'Turn microphone on'}
            title={micOn ? 'Turn microphone off' : 'Turn microphone on'}
            onClick={() => saveSettings({ microphone_enabled: !micOn })}>
            {micOn ? <Mic /> : <MicOff className="text-destructive" />}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Switch theme" title="Switch theme"
            onClick={() => saveSettings({ theme: light ? 'dark' : 'light' })}>
            {light ? <Moon /> : <Sun />}
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/assistant" element={<Assistant />} />
            <Route path="/month" element={<CalendarPage key="m" view="dayGridMonth" />} />
            <Route path="/week" element={<CalendarPage key="w" view="timeGridWeek" />} />
            <Route path="/day" element={<CalendarPage key="d" view="timeGridDay" />} />
            <Route path="/upcoming" element={<EventsList key="u" mode="upcoming" />} />
            <Route path="/completed" element={<EventsList key="c" mode="completed" />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </div>
      </SidebarInset>

      {editor && <EventEditor key={editor.id ?? 'new'} draft={editor} onClose={() => openEditor(null)} />}
      <Toaster position="bottom-center" theme={light ? 'light' : 'dark'} />
    </SidebarProvider>
  );
}
