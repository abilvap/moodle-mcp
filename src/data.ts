import { createHash } from "node:crypto";
import { plain } from "./files.js";
import { Moodle, Problem, message } from "./moodle.js";

type Course = { id: number; fullname: string; shortname: string };
type FileInfo = {
  filename: string;
  fileurl: string;
  timemodified?: number;
  type?: string;
};
type Section = {
  name: string;
  modules: {
    id: number;
    name: string;
    modname: string;
    description?: string;
    contents?: FileInfo[];
  }[];
};
type Assignment = {
  id: number;
  cmid: number;
  name: string;
  duedate: number;
  timemodified: number;
  intro?: string;
};
type Event = {
  id: number;
  name: string;
  timestart: number;
  timeduration: number;
};
type Result = { warnings?: unknown[] };
export const iso = (sec: number) =>
  sec ? new Date(sec * 1000).toISOString() : null;
export const matches = (query: string, ...names: string[]) =>
  names.join(" ").toLowerCase().includes(query.trim().toLowerCase());
export async function courses(m: Moodle) {
  const { userid } = await m.site();
  return (
    await m.call<Course[]>("core_enrol_get_users_courses", { userid })
  ).map(({ id, fullname, shortname }) => ({ id, fullname, shortname }));
}
export async function materials(m: Moodle, courseId: number) {
  const sections = await m.call<Section[]>("core_course_get_contents", {
    courseid: courseId,
  });
  return sections.flatMap((s) =>
    s.modules.map((mod) => ({
      courseId,
      section: s.name,
      moduleId: mod.id,
      title: mod.name,
      type: mod.modname,
      description: plain(mod.description).slice(0, 2000),
      files: (mod.contents ?? [])
        .filter((f) => f.type === "file" && f.fileurl)
        .map((f) => ({
          fileId: createHash("sha256")
            .update(mod.id + "|" + f.fileurl)
            .digest("hex")
            .slice(0, 24),
          filename: f.filename,
          modified: iso(f.timemodified ?? 0),
          fileurl: f.fileurl,
        })),
    })),
  );
}
export async function assignments(m: Moodle, courseId?: number) {
  const data = await m.call<
    Result & {
      courses: { id: number; fullname: string; assignments: Assignment[] }[];
    }
  >("mod_assign_get_assignments", courseId ? { "courseids[0]": courseId } : {});
  return {
    warning: data.warnings?.length ? "Some assignments unavailable" : undefined,
    items: data.courses.flatMap((c) =>
      c.assignments.map((a) => ({
        courseId: c.id,
        course: c.fullname,
        id: a.id,
        url: m.assignmentUrl(a.cmid),
        title: a.name,
        due: iso(a.duedate),
        modified: iso(a.timemodified),
        instructions: plain(a.intro).slice(0, 4000),
      })),
    ),
  };
}
export async function events(m: Moodle) {
  const data = await m.call<Result & { events: Event[] }>(
    "core_calendar_get_calendar_upcoming_view",
  );
  return {
    warning: data.warnings?.length ? "Some events unavailable" : undefined,
    items: data.events.map((e) => ({
      id: e.id,
      title: e.name,
      start: iso(e.timestart),
      durationSeconds: e.timeduration,
    })),
  };
}
export async function overview(
  m: Moodle,
  days: number,
  ahead: number,
  now = Math.floor(Date.now() / 1000),
) {
  const from = iso(now - days * 86400)!,
    until = iso(now + ahead * 86400)!,
    today = iso(now)!;
  const warnings: string[] = [];
  const recent = (date: string | null) =>
    !!date && date >= from && date <= today;
  const future = (date: string | null) =>
    !!date && date >= today && date <= until;
  const fetchPart = async <T>(label: string, fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      warnings.push(label + ": " + message(e));
    }
  };
  const [list, tasks, calendar] = await Promise.all([
    fetchPart("Courses", () => courses(m)),
    fetchPart("Assignments", () => assignments(m)),
    fetchPart("Calendar", () => events(m)),
  ]);
  if (tasks?.warning) warnings.push(tasks.warning);
  if (calendar?.warning) warnings.push(calendar.warning);
  const files: {
    fileId: string;
    filename: string;
    modified: string | null;
    courseId: number;
    course: string;
    title: string;
  }[] = [];
  const queue = [...(list ?? [])];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) {
        const course = queue.shift()!;
        const mods = await fetchPart(course.fullname, () =>
          materials(m, course.id),
        );
        for (const mod of mods ?? [])
          for (const { fileurl, ...file } of mod.files)
            if (recent(file.modified))
              files.push({
                ...file,
                courseId: course.id,
                course: course.fullname,
                title: mod.title,
              });
      }
    }),
  );
  const items = tasks?.items.map(({ instructions, ...task }) => task) ?? [];
  return {
    from,
    now: today,
    until,
    coverage:
      "Calendar limited to Moodle upcoming view. Assignment dates may exclude personal extensions and include submitted work. Files reflect modification time, not publication time.",
    warnings,
    changedAssignments: items.filter((a) => recent(a.modified)),
    deadlines: items
      .filter((a) => future(a.due))
      .sort((a, b) => a.due!.localeCompare(b.due!)),
    upcomingEvents: calendar?.items.filter((e) => future(e.start)) ?? [],
    changedFiles: files,
  };
}
