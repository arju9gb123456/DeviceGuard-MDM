-- "Update app" command: the tablet downloads and installs the version published with the panel
alter table public.device_commands drop constraint device_commands_type_check;
alter table public.device_commands add constraint device_commands_type_check check (type in ('sync','lock','ring','message','reboot','clear_restrictions','release','update'));
