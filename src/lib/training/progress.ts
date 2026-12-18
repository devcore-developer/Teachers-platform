import { Prisma } from "@prisma/client";

import type { ViewerIdentity } from "@/lib/training/access";
import {
  canManageTraining,
  supervisorTrainingGateError,
} from "@/lib/training/access";
import { db } from "@/lib/db";
import { getActiveAcademicYear } from "@/lib/academic-year";
import {
  issueCourseCompletionCertificate,
  type CompletionCertificateOutcome,
} from "@/lib/certificates/auto-issue";
import {
  notifyCourseCompleted,
  notifyCourseLessonCompleted,
} from "@/lib/notifications/center";
import { isYouTubeUrl } from "@/lib/media/video-url";

/* ------------------------------------------------------------------ */
/* Batch 1 — learning progress & course completion.                    */
/*                                                                     */
/* Closes the original HTML platform's learning loop on real data:     */
/*   enroll -> complete every published lesson -> pass every published */
/*   course assessment -> CourseCompletion (hours + best score) ->     */
/*   auto-issued certificate (when a school signatory exists) ->       */
/*   in-app notifications.                                             */
/*                                                                     */
/* Server-side only: the viewer identity always comes from the         */
/* session; every write re-checks course visibility, lesson            */
/* publication and enrollment. Progress marks and completions are      */
/* idempotent through DB unique constraints.                           */
/*                                                                     */
/* Supervisor-training gate (IT assignment rule): teacher progress     */
/* writes on supervisor-authored courses additionally require a        */
/* current assignment to that exact supervisor — applied to BOTH the   */
/* manual mark path and the mandatory-playback heartbeat path.         */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Result shape (mirrors the training service convention)              */
/* ------------------------------------------------------------------ */

export type ProgressErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "ENROLLMENT_REQUIRED"
  | "LESSON_NOT_PUBLISHED"
  | "ALREADY_COMPLETED"
  | /** manual completion rejected for video lessons */ "VIDEO_WATCH_REQUIRED"
  | /** sequential gate: previous lessons incomplete */ "LESSON_LOCKED"
  | "UNKNOWN";

export type ProgressResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      message: string;
      code?: ProgressErrorCode;
    };

function progressFail<T>(
  message: string,
  code: ProgressErrorCode
): ProgressResult<T> {
  return { ok: false, message, code };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

/* ------------------------------------------------------------------ */
/* Read model — the full learning status of one viewer on one course   */
/* ------------------------------------------------------------------ */

export interface LessonProgressRow {
  lessonId: string;
  completed: boolean;
  completedAt: Date | null;
}

/** Mandatory-playback watch ledger rows (resume + progress restore). */
export interface LessonWatchStateRow {
  lessonId: string;
  watchSeconds: number;
  maxPositionSeconds: number;
  lastPositionSeconds: number;
}

export interface CourseLearningStatus {
  courseId: string;
  enrolled: boolean;
  /** Mandatory-learning policy snapshot for the UI. */
  requireSequentialLessons: boolean;
  lessonCompletionThreshold: number;
  watchStates: LessonWatchStateRow[];
  /** Published lessons of the course (the requirement pool). */
  totalLessons: number;
  completedLessons: number;
  /** 0..100 — completion of the published-lesson pool. */
  lessonsPercent: number;
  completedLessonIds: string[];
  lessons: LessonProgressRow[];
  /** Published assessments bound to this course. */
  assessments: Array<{
    id: string;
    titleAr: string;
    passingScore: number;
    maxScore: number;
    bestPercentage: number | null;
    passed: boolean | null;
    attemptsUsed: number;
    attemptLimit: number | null;
  }>;
  /** Every published lesson completed AND every published assessment passed. */
  requirementsMet: boolean;
  completion: {
    id: string;
    completedAt: Date;
    totalLessons: number;
    completedLessons: number;
    bestPercentage: number | null;
    hours: number | null;
    certificateId: string | null;
  } | null;
}

/**
 * Full learning status for the course learning page. Visibility rules
 * mirror getCourseForViewer (published + own school or platform-wide;
 * managers may preview their school's non-published courses) plus the
 * supervisor-training gate for teacher viewers.
 */
export async function getCourseLearningStatus(
  viewer: ViewerIdentity,
  courseId: string
): Promise<ProgressResult<CourseLearningStatus>> {
  const course = await db.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      status: true,
      schoolId: true,
      estimatedHours: true,
      requireSequentialLessons: true,
      lessonCompletionThreshold: true,
      createdById: true,
      createdBy: { select: { role: true } },
      sections: {
        orderBy: { orderIndex: "asc" },
        select: {
          lessons: {
            where: { isPublished: true },
            orderBy: { orderIndex: "asc" },
            select: { id: true },
          },
        },
      },
      assessments: {
        where: { status: "PUBLISHED" },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          titleAr: true,
          passingScore: true,
          maxScore: true,
          attemptLimit: true,
        },
      },
    },
  });
  if (!course) return progressFail("الدورة غير موجودة", "NOT_FOUND");
  const publishedLessons = course.sections.flatMap((section) => section.lessons);

  const managerPreview =
    canManageTraining(viewer.role) &&
    (viewer.role === "SUPER_ADMIN" || course.schoolId === viewer.schoolId);
  const allowed =
    managerPreview ||
    (course.status === "PUBLISHED" &&
      (course.schoolId === null || course.schoolId === viewer.schoolId));
  if (!allowed) {
    return progressFail("هذه الدورة غير متاحة لك", "FORBIDDEN");
  }

  // Supervisor-training gate (IT assignment rule) — defense in depth:
  // the learning page already gates via getCourseForViewer, this keeps
  // the status read unusable through any other call path.
  const supervisorGate = await supervisorTrainingGateError(viewer, {
    createdById: course.createdById,
    createdBy: course.createdBy,
  });
  if (supervisorGate) {
    return progressFail(supervisorGate.message, "FORBIDDEN");
  }

  const [progressRows, enrollment, attempts, completion, watchRows] = await Promise.all([
    db.courseLessonProgress.findMany({
      where: { courseId: course.id, userId: viewer.id },
      select: { lessonId: true, completedAt: true },
    }),
    db.courseEnrollment.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: viewer.id } },
      select: { id: true },
    }),
    db.assessmentAttempt.findMany({
      where: {
        userId: viewer.id,
        assessmentId: {
          in: course.assessments.map((assessment) => assessment.id),
        },
      },
      select: {
        assessmentId: true,
        status: true,
        passed: true,
        percentage: true,
      },
    }),
    db.courseCompletion.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: viewer.id } },
      select: {
        id: true,
        completedAt: true,
        totalLessons: true,
        completedLessons: true,
        bestPercentage: true,
        hours: true,
        certificateId: true,
      },
    }),
    db.lessonWatchState.findMany({
      where: { courseId: course.id, userId: viewer.id },
      select: {
        lessonId: true,
        watchSeconds: true,
        maxPositionSeconds: true,
        lastPositionSeconds: true,
      },
    }),
  ]);

  const completedAtByLesson = new Map(
    progressRows.map((row) => [row.lessonId, row.completedAt])
  );
  const completedLessonIds = publishedLessons
    .filter((lesson) => completedAtByLesson.has(lesson.id))
    .map((lesson) => lesson.id);

  // Best percentage per assessment across the viewer's attempts
  // (mirrors the manual eligibility engine: passed = flag or status).
  const assessmentRows = course.assessments.map((assessment) => {
    const own = attempts.filter(
      (attempt) => attempt.assessmentId === assessment.id
    );
    const passedAttempts = own.filter(
      (attempt) => attempt.passed === true || attempt.status === "PASSED"
    );
    const bestPercentage = passedAttempts.reduce<number | null>(
      (best, attempt) =>
        attempt.percentage !== null &&
        (best === null || attempt.percentage > best)
          ? attempt.percentage
          : best,
      null
    );
    return {
      id: assessment.id,
      titleAr: assessment.titleAr,
      passingScore: assessment.passingScore,
      maxScore: assessment.maxScore,
      bestPercentage,
      passed: passedAttempts.length > 0,
      attemptsUsed: own.length,
      attemptLimit: assessment.attemptLimit,
    };
  });

  const totalLessons = publishedLessons.length;
  const completedLessons = completedLessonIds.length;
  const allLessonsDone = totalLessons === 0 || completedLessons >= totalLessons;
  const allAssessmentsPassed = assessmentRows.every(
    (assessment) => assessment.passed
  );

  return {
    ok: true,
    data: {
      courseId: course.id,
      enrolled: enrollment !== null,
      requireSequentialLessons: course.requireSequentialLessons,
      lessonCompletionThreshold: course.lessonCompletionThreshold,
      watchStates: watchRows.map((row) => ({
        lessonId: row.lessonId,
        watchSeconds: row.watchSeconds,
        maxPositionSeconds: row.maxPositionSeconds,
        lastPositionSeconds: row.lastPositionSeconds,
      })),
      totalLessons,
      completedLessons,
      lessonsPercent:
        totalLessons === 0
          ? 100
          : Math.round((completedLessons / totalLessons) * 100),
      completedLessonIds,
      lessons: publishedLessons.map((lesson) => ({
        lessonId: lesson.id,
        completed: completedAtByLesson.has(lesson.id),
        completedAt: completedAtByLesson.get(lesson.id) ?? null,
      })),
      assessments: assessmentRows,
      requirementsMet: allLessonsDone && allAssessmentsPassed,
      completion: completion ?? null,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Exam gating — the original HTML rule: no test before the lessons    */
/* ------------------------------------------------------------------ */

export interface LessonGateStatus {
  required: number;
  completed: number;
  percent: number;
  unlocked: boolean;
}

/**
 * Server-side exam gate for course-bound assessments: the attempt can
 * start only after EVERY published lesson of the course is completed
 * (the original HTML v11CanTest rule). Courses without published
 * lessons are vacuously unlocked — the assessment engine keeps its own
 * availability/enrollment/attempt rules on top of this gate.
 */
export async function lessonGateStatus(
  viewer: ViewerIdentity,
  courseId: string
): Promise<LessonGateStatus> {
  const [total, completed] = await Promise.all([
    db.courseLesson.count({
      where: { isPublished: true, section: { courseId } },
    }),
    db.courseLessonProgress.count({
      where: {
        userId: viewer.id,
        lesson: { isPublished: true, section: { courseId } },
      },
    }),
  ]);
  return {
    required: total,
    completed,
    percent: total === 0 ? 100 : Math.round((completed / total) * 100),
    unlocked: completed >= total,
  };
}

/** Rejection message for a locked exam — surfaced verbatim by the
 * assessment service when startAttempt runs before the lessons are done. */
export function lessonGateMessage(gate: LessonGateStatus): string {
  return `أكمل دروس الدورة أولًا قبل إجراء الاختبار — أنجزت ${gate.completed} من ${gate.required} درسًا (${gate.percent}%)`;
}

/* ------------------------------------------------------------------ */
/* Writes — lesson completion                                          */
/* ------------------------------------------------------------------ */

export interface MarkLessonOutcome {
  alreadyCompleted: boolean;
  progressId: string;
  lessonsPercent: number;
  /** Set when this very mark satisfied the whole course. */
  courseCompleted: CourseCompletionOutcome | null;
}

/**
 * Mark one published lesson as completed for the viewer. TEACHERs are
 * auto-enrolled on the first mark (the original HTML "فتح التدريب"
 * behavior — opening the training starts it). Staff viewers
 * (managers/supervisors previewing) never write progress rows.
 */
export async function markLessonComplete(
  viewer: ViewerIdentity,
  courseId: string,
  lessonId: string,
  /** "watch" = called by the mandatory-playback heartbeat (trusted path). */
  options?: { source?: "manual" | "watch" }
): Promise<ProgressResult<MarkLessonOutcome>> {
  const lesson = await db.courseLesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      type: true,
      videoUrl: true,
      isPublished: true,
      section: {
        select: {
          courseId: true,
          course: {
            select: {
              id: true,
              status: true,
              schoolId: true,
              requireSequentialLessons: true,
              createdById: true,
              createdBy: { select: { role: true } },
            },
          },
        },
      },
    },
  });
  if (!lesson || lesson.section.courseId !== courseId) {
    return progressFail("الدرس غير موجود في هذه الدورة", "NOT_FOUND");
  }
  const course = lesson.section.course;
  const managerPreview =
    canManageTraining(viewer.role) &&
    (viewer.role === "SUPER_ADMIN" || course.schoolId === viewer.schoolId);
  const visible =
    managerPreview ||
    (course.status === "PUBLISHED" &&
      (course.schoolId === null || course.schoolId === viewer.schoolId));
  if (!visible) {
    return progressFail("هذه الدورة غير متاحة لك", "FORBIDDEN");
  }

  // Supervisor-training gate (IT assignment rule) — enforced BEFORE any
  // write, for BOTH the manual mark and the heartbeat "watch" source:
  // an unassigned (or reassigned-away) teacher cannot keep completing
  // lessons of a supervisor-authored course through a direct call.
  const supervisorGate = await supervisorTrainingGateError(viewer, {
    createdById: course.createdById,
    createdBy: course.createdBy,
  });
  if (supervisorGate) {
    return progressFail(supervisorGate.message, "FORBIDDEN");
  }

  if (!lesson.isPublished) {
    return progressFail("هذا الدرس غير منشور بعد", "LESSON_NOT_PUBLISHED");
  }

  // Mandatory playback: lessons backed by a WATCHABLE video complete
  // ONLY through the server-validated watch threshold — the heartbeat
  // path passes source:"watch" and skips this. Covers type VIDEO with a
  // stored URL (uploaded R2 files and YouTube links) and EXTERNAL_VIDEO
  // YouTube links; Vimeo or plain external links stay manually
  // verifiable, and a VIDEO row without any URL keeps its manual toggle
  // (nothing watchable to measure). This closes the EXTERNAL_VIDEO hole
  // where a direct action call could mark a video lesson complete
  // without watching it — the UI hides the button for exactly this set.
  const governableVideo =
    lesson.type === "VIDEO"
      ? lesson.videoUrl !== null
      : lesson.type === "EXTERNAL_VIDEO" &&
        lesson.videoUrl !== null &&
        isYouTubeUrl(lesson.videoUrl);
  if (governableVideo && options?.source !== "watch") {
    return progressFail(
      "تُنجز دروس الفيديو تلقائيًا بعد مشاهدة النسبة المطلوبة على الخادم",
      "VIDEO_WATCH_REQUIRED"
    );
  }

  // Sequential gate — every published lesson BEFORE this one must be
  // completed when the course enforces sequential learning. Applies to
  // BOTH learner categories (TEACHER + administrative TRAINEE) and both
  // write paths (manual + heartbeat): API requests cannot skip ahead.
  if (
    course.requireSequentialLessons &&
    (viewer.role === "TEACHER" || viewer.role === "TRAINEE")
  ) {
    const sections = await db.courseSection.findMany({
      where: { courseId: course.id },
      orderBy: { orderIndex: "asc" },
      select: {
        lessons: {
          where: { isPublished: true },
          orderBy: { orderIndex: "asc" },
          select: { id: true, titleAr: true },
        },
      },
    });
    const ordered = sections.flatMap((section) => section.lessons);
    const index = ordered.findIndex((entry) => entry.id === lesson.id);
    if (index > 0) {
      const previousIds = ordered.slice(0, index).map((entry) => entry.id);
      const completedRows = await db.courseLessonProgress.findMany({
        where: { userId: viewer.id, lessonId: { in: previousIds } },
        select: { lessonId: true },
      });
      const completedSet = new Set(completedRows.map((row) => row.lessonId));
      if (completedSet.size < previousIds.length) {
        const blocker = ordered
          .slice(0, index)
          .find((entry) => !completedSet.has(entry.id));
        return progressFail(
          `الدرس مقفل — أكمل درس «${blocker?.titleAr ?? "الدرس السابق"}» أولًا بالترتيب`,
          "LESSON_LOCKED"
        );
      }
    }
  }

  // Only the learner categories (TEACHER + administrative TRAINEE)
  // build progress; staff previews never write rows.
  if (viewer.role !== "TEACHER" && viewer.role !== "TRAINEE") {
    return progressFail(
      "متابعة تقدم الدروس متاحة للمعلمين والمتدربين الإداريين فقط",
      "FORBIDDEN"
    );
  }

  // Enrollment policy — TEACHER keeps the auto-enroll-on-first-mark
  // model (idempotent; the original "فتح التدريب" behavior, unchanged).
  // TRAINEE must EXPLICITLY enroll first (details page → enrollTeacher):
  // a trainee who only opened the course details can never have their
  // enrollment created implicitly by a lesson mark or a heartbeat — the
  // content gate lives in assertLessonPlayable/getLessonForViewer, and
  // this check keeps even a crafted direct call from enrolling them.
  const enrolled = await db.courseEnrollment.findUnique({
    where: { courseId_userId: { courseId: course.id, userId: viewer.id } },
    select: { id: true },
  });
  if (!enrolled) {
    if (viewer.role === "TRAINEE") {
      return progressFail(
        "سجّل في الدورة أولًا من صفحة الدورة قبل بدء محتواها",
        "ENROLLMENT_REQUIRED"
      );
    }
    if (viewer.role === "TEACHER") {
      try {
        await db.courseEnrollment.create({
          data: { courseId: course.id, userId: viewer.id, status: "ACTIVE" },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
  }

  const existing = await db.courseLessonProgress.findUnique({
    where: { lessonId_userId: { lessonId: lesson.id, userId: viewer.id } },
    select: { id: true },
  });
  let progressId = existing?.id ?? "";
  let alreadyCompleted = false;
  if (existing) {
    alreadyCompleted = true;
  } else {
    try {
      const created = await db.courseLessonProgress.create({
        data: { courseId: course.id, lessonId: lesson.id, userId: viewer.id },
        select: { id: true },
      });
      progressId = created.id;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await db.courseLessonProgress.findUnique({
        where: { lessonId_userId: { lessonId: lesson.id, userId: viewer.id } },
        select: { id: true },
      });
      progressId = raced?.id ?? "";
      alreadyCompleted = true;
    }
  }

  const gate = await lessonGateStatus(viewer, course.id);
  if (!alreadyCompleted) {
    await notifyCourseLessonCompleted({
      teacherId: viewer.id,
      courseId: course.id,
      lessonsPercent: gate.percent,
    });
  }

  // Every lesson done -> try to close the course now (a pending
  // assessment may still hold it back; maybeCompleteCourse re-checks).
  const courseCompleted = gate.unlocked
    ? await maybeCompleteCourse(viewer.id, course.id)
    : null;

  return {
    ok: true,
    data: {
      alreadyCompleted,
      progressId,
      lessonsPercent: gate.percent,
      courseCompleted,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Writes — course completion (idempotent, called from two paths)      */
/* ------------------------------------------------------------------ */

export interface CourseCompletionOutcome {
  created: boolean;
  completionId: string;
  hours: number | null;
  bestPercentage: number | null;
  certificate: CompletionCertificateOutcome | null;
  /** Why no certificate exists yet (null when one was issued/linked). */
  certificateBlockedReason: string | null;
}

/**
 * Create the CourseCompletion row when (and only when) the requirements
 * are met: every published lesson completed AND every published course
 * assessment passed. Idempotent — an existing completion short-circuits,
 * and concurrent callers collapse on the unique (courseId, userId)
 * constraint. Called after the last lesson mark and after any PASSED
 * attempt (auto-graded or manually reviewed). Reachability is already
 * guaranteed by the callers' gates — this function stays a pure
 * requirement checker over real persisted data.
 */
export async function maybeCompleteCourse(
  userId: string,
  courseId: string,
  certifiedById?: string
): Promise<CourseCompletionOutcome | null> {
  const course = await db.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      schoolId: true,
      estimatedHours: true,
      sections: {
        select: {
          lessons: {
            where: { isPublished: true },
            select: { id: true },
          },
        },
      },
      assessments: { where: { status: "PUBLISHED" }, select: { id: true } },
    },
  });
  if (!course) return null;
  const publishedLessonIds = course.sections.flatMap(
    (section) => section.lessons
  );

  const existing = await db.courseCompletion.findUnique({
    where: { courseId_userId: { courseId: course.id, userId } },
    select: {
      id: true,
      hours: true,
      bestPercentage: true,
      certificateId: true,
    },
  });
  if (existing) {
    return {
      created: false,
      completionId: existing.id,
      hours: existing.hours,
      bestPercentage: existing.bestPercentage,
      certificate: existing.certificateId
        ? {
            certificateId: existing.certificateId,
            created: false,
            blockedReason: null,
          }
        : null,
      certificateBlockedReason: existing.certificateId
        ? null
        : "CERTIFICATE_PENDING",
    };
  }

  const [completedCount, attempts] = await Promise.all([
    db.courseLessonProgress.count({
      where: {
        userId,
        lesson: { isPublished: true, section: { courseId: course.id } },
      },
    }),
    db.assessmentAttempt.findMany({
      where: {
        userId,
        assessmentId: {
          in: course.assessments.map((assessment) => assessment.id),
        },
      },
      select: {
        assessmentId: true,
        status: true,
        passed: true,
        percentage: true,
      },
    }),
  ]);

  const totalLessons = publishedLessonIds.length;
  if (totalLessons > 0 && completedCount < totalLessons) return null;

  for (const assessment of course.assessments) {
    const passed = attempts.some(
      (attempt) =>
        attempt.assessmentId === assessment.id &&
        (attempt.status === "PASSED" || attempt.passed === true)
    );
    if (!passed) return null;
  }

  const passedPercentages = attempts
    .filter(
      (attempt) => attempt.status === "PASSED" || attempt.passed === true
    )
    .map((attempt) => attempt.percentage)
    .filter((value): value is number => value !== null);
  const bestPercentage = passedPercentages.length
    ? Math.max(...passedPercentages)
    : null;

  let created: { id: string };
  try {
    created = await db.courseCompletion.create({
      data: {
        courseId: course.id,
        userId,
        courseSchoolId: course.schoolId,
        totalLessons,
        completedLessons: completedCount,
        bestPercentage,
        hours: course.estimatedHours ?? null,
        certifiedById: certifiedById ?? null,
        // Batch 2 — stamp the ACTIVE ACADEMIC YEAR so the annual hours,
        // the 35-hour target and the yearly archive count this row in
        // the right year (HTML v26 parity).
        academicYear: await getActiveAcademicYear(),
      },
      select: { id: true },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await db.courseCompletion.findUnique({
        where: { courseId_userId: { courseId: course.id, userId } },
        select: { id: true, hours: true, bestPercentage: true },
      });
      return raced
        ? {
            created: false,
            completionId: raced.id,
            hours: raced.hours,
            bestPercentage: raced.bestPercentage,
            certificate: null,
            certificateBlockedReason: "CERTIFICATE_PENDING",
          }
        : null;
    }
    throw error;
  }

  // Auto certificate — best effort: a missing school signatory blocks
  // ONLY the certificate, never the completion itself.
  const certificate = await issueCourseCompletionCertificate({
    teacherId: userId,
    courseId: course.id,
    completionId: created.id,
  });

  if (certificate.certificateId) {
    await db.courseCompletion.update({
      where: { id: created.id },
      data: { certificateId: certificate.certificateId },
    });
  }

  await notifyCourseCompleted({
    teacherId: userId,
    courseId: course.id,
    completionId: created.id,
    certificateId: certificate.certificateId,
    hours: course.estimatedHours ?? null,
  });

  return {
    created: true,
    completionId: created.id,
    hours: course.estimatedHours ?? null,
    bestPercentage,
    certificate: certificate.certificateId
      ? {
          certificateId: certificate.certificateId,
          created: true,
          blockedReason: null,
        }
      : null,
    certificateBlockedReason: certificate.blockedReason,
  };
}