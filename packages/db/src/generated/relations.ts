import { relations } from "drizzle-orm/relations";
import { usersInAuth, emails, customerSources, accountSources, customerLists, programmes, enrolments, lynxChats, lynxMessages, profiles, aiCalls, cvs, cvVersions, lynxFacts, candidates, consents, jobSources, jobRuns, jobs, candidateMatchState, intakes, deliverables, deliverableVersions, companies, companyMembers, companyInvites, jobPostings, intakeQuestions, candidateProfileViews, applicationEvents, applications, shortlists, candidateInvites, interviews, notifications, interviewProctoringEvents, candidateSearches, candidateSearch, newsletterNotes, customerSourceVisits, emailedJobs, emailPreferences, jobSaves, shortlistCandidates, newsletterTips, candidateSearchResults, jobMatches, customerListRows } from "./schema";

export const emailsRelations = relations(emails, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [emails.userId],
		references: [usersInAuth.id]
	}),
}));

export const usersInAuthRelations = relations(usersInAuth, ({many}) => ({
	emails: many(emails),
	customerSources: many(customerSources),
	accountSources: many(accountSources),
	customerLists: many(customerLists),
	enrolments_createdBy: many(enrolments, {
		relationName: "enrolments_createdBy_usersInAuth_id"
	}),
	enrolments_userId: many(enrolments, {
		relationName: "enrolments_userId_usersInAuth_id"
	}),
	lynxChats: many(lynxChats),
	profiles: many(profiles),
	aiCalls: many(aiCalls),
	cvs: many(cvs),
	cvVersions: many(cvVersions),
	lynxFacts: many(lynxFacts),
	candidates: many(candidates),
	consents: many(consents),
	candidateMatchStates: many(candidateMatchState),
	companies_createdBy: many(companies, {
		relationName: "companies_createdBy_usersInAuth_id"
	}),
	companies_reviewedBy: many(companies, {
		relationName: "companies_reviewedBy_usersInAuth_id"
	}),
	companyMembers: many(companyMembers),
	companyInvites_acceptedBy: many(companyInvites, {
		relationName: "companyInvites_acceptedBy_usersInAuth_id"
	}),
	companyInvites_invitedBy: many(companyInvites, {
		relationName: "companyInvites_invitedBy_usersInAuth_id"
	}),
	jobPostings: many(jobPostings),
	intakes: many(intakes),
	intakeQuestions: many(intakeQuestions),
	candidateProfileViews_candidateId: many(candidateProfileViews, {
		relationName: "candidateProfileViews_candidateId_usersInAuth_id"
	}),
	candidateProfileViews_recruiterId: many(candidateProfileViews, {
		relationName: "candidateProfileViews_recruiterId_usersInAuth_id"
	}),
	applicationEvents: many(applicationEvents),
	shortlists: many(shortlists),
	candidateInvites_candidateId: many(candidateInvites, {
		relationName: "candidateInvites_candidateId_usersInAuth_id"
	}),
	candidateInvites_recruiterId: many(candidateInvites, {
		relationName: "candidateInvites_recruiterId_usersInAuth_id"
	}),
	interviews_candidateId: many(interviews, {
		relationName: "interviews_candidateId_usersInAuth_id"
	}),
	interviews_integrityReviewedBy: many(interviews, {
		relationName: "interviews_integrityReviewedBy_usersInAuth_id"
	}),
	applications: many(applications),
	notifications: many(notifications),
	candidateSearches: many(candidateSearches),
	newsletterNotes: many(newsletterNotes),
	emailedJobs: many(emailedJobs),
	emailPreferences: many(emailPreferences),
	jobSaves: many(jobSaves),
	shortlistCandidates_addedBy: many(shortlistCandidates, {
		relationName: "shortlistCandidates_addedBy_usersInAuth_id"
	}),
	shortlistCandidates_candidateId: many(shortlistCandidates, {
		relationName: "shortlistCandidates_candidateId_usersInAuth_id"
	}),
	newsletterTips: many(newsletterTips),
	candidateSearchResults: many(candidateSearchResults),
	jobMatches: many(jobMatches),
}));

export const customerSourcesRelations = relations(customerSources, ({one, many}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [customerSources.createdBy],
		references: [usersInAuth.id]
	}),
	accountSources: many(accountSources),
	customerLists: many(customerLists),
	enrolments: many(enrolments),
	customerSourceVisits: many(customerSourceVisits),
}));

export const accountSourcesRelations = relations(accountSources, ({one}) => ({
	customerSource: one(customerSources, {
		fields: [accountSources.sourceId],
		references: [customerSources.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [accountSources.userId],
		references: [usersInAuth.id]
	}),
}));

export const customerListsRelations = relations(customerLists, ({one, many}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [customerLists.createdBy],
		references: [usersInAuth.id]
	}),
	programme: one(programmes, {
		fields: [customerLists.programmeId],
		references: [programmes.id]
	}),
	customerSource: one(customerSources, {
		fields: [customerLists.sourceId],
		references: [customerSources.id]
	}),
	enrolments: many(enrolments),
	customerListRows: many(customerListRows),
}));

export const programmesRelations = relations(programmes, ({many}) => ({
	customerLists: many(customerLists),
	enrolments: many(enrolments),
}));

export const enrolmentsRelations = relations(enrolments, ({one, many}) => ({
	usersInAuth_createdBy: one(usersInAuth, {
		fields: [enrolments.createdBy],
		references: [usersInAuth.id],
		relationName: "enrolments_createdBy_usersInAuth_id"
	}),
	customerList: one(customerLists, {
		fields: [enrolments.listId],
		references: [customerLists.id]
	}),
	programme: one(programmes, {
		fields: [enrolments.programmeId],
		references: [programmes.id]
	}),
	customerSource: one(customerSources, {
		fields: [enrolments.sourceId],
		references: [customerSources.id]
	}),
	usersInAuth_userId: one(usersInAuth, {
		fields: [enrolments.userId],
		references: [usersInAuth.id],
		relationName: "enrolments_userId_usersInAuth_id"
	}),
	intakes: many(intakes),
	customerListRows: many(customerListRows),
}));

export const lynxChatsRelations = relations(lynxChats, ({one, many}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [lynxChats.userId],
		references: [usersInAuth.id]
	}),
	lynxMessages: many(lynxMessages),
}));

export const lynxMessagesRelations = relations(lynxMessages, ({one}) => ({
	lynxChat: one(lynxChats, {
		fields: [lynxMessages.chatId],
		references: [lynxChats.id]
	}),
}));

export const profilesRelations = relations(profiles, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [profiles.id],
		references: [usersInAuth.id]
	}),
}));

export const aiCallsRelations = relations(aiCalls, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [aiCalls.userId],
		references: [usersInAuth.id]
	}),
}));

export const cvsRelations = relations(cvs, ({one, many}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [cvs.userId],
		references: [usersInAuth.id]
	}),
	cvVersions: many(cvVersions),
}));

export const cvVersionsRelations = relations(cvVersions, ({one, many}) => ({
	cv: one(cvs, {
		fields: [cvVersions.cvId],
		references: [cvs.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [cvVersions.userId],
		references: [usersInAuth.id]
	}),
	lynxFacts: many(lynxFacts),
	candidates: many(candidates),
	intakes: many(intakes),
	applications: many(applications),
}));

export const lynxFactsRelations = relations(lynxFacts, ({one}) => ({
	cvVersion: one(cvVersions, {
		fields: [lynxFacts.cvVersionId],
		references: [cvVersions.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [lynxFacts.userId],
		references: [usersInAuth.id]
	}),
}));

export const candidatesRelations = relations(candidates, ({one, many}) => ({
	cvVersion: one(cvVersions, {
		fields: [candidates.matchingCvVersionId],
		references: [cvVersions.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [candidates.userId],
		references: [usersInAuth.id]
	}),
	candidateSearches: many(candidateSearch),
}));

export const consentsRelations = relations(consents, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [consents.userId],
		references: [usersInAuth.id]
	}),
}));

export const jobRunsRelations = relations(jobRuns, ({one}) => ({
	jobSource: one(jobSources, {
		fields: [jobRuns.sourceId],
		references: [jobSources.id]
	}),
}));

export const jobSourcesRelations = relations(jobSources, ({many}) => ({
	jobRuns: many(jobRuns),
	jobs: many(jobs),
}));

export const jobsRelations = relations(jobs, ({one, many}) => ({
	job: one(jobs, {
		fields: [jobs.duplicateOf],
		references: [jobs.id],
		relationName: "jobs_duplicateOf_jobs_id"
	}),
	jobs: many(jobs, {
		relationName: "jobs_duplicateOf_jobs_id"
	}),
	jobSource: one(jobSources, {
		fields: [jobs.sourceId],
		references: [jobSources.id]
	}),
	interviews: many(interviews),
	emailedJobs: many(emailedJobs),
	jobSaves: many(jobSaves),
	jobMatches: many(jobMatches),
}));

export const candidateMatchStateRelations = relations(candidateMatchState, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [candidateMatchState.userId],
		references: [usersInAuth.id]
	}),
}));

export const deliverablesRelations = relations(deliverables, ({one, many}) => ({
	intake: one(intakes, {
		fields: [deliverables.enrolmentId],
		references: [intakes.enrolmentId]
	}),
	deliverableVersions: many(deliverableVersions),
}));

export const intakesRelations = relations(intakes, ({one, many}) => ({
	deliverables: many(deliverables),
	cvVersion: one(cvVersions, {
		fields: [intakes.cvVersionId],
		references: [cvVersions.id]
	}),
	enrolment: one(enrolments, {
		fields: [intakes.enrolmentId],
		references: [enrolments.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [intakes.userId],
		references: [usersInAuth.id]
	}),
	intakeQuestions: many(intakeQuestions),
}));

export const deliverableVersionsRelations = relations(deliverableVersions, ({one}) => ({
	deliverable: one(deliverables, {
		fields: [deliverableVersions.deliverableId],
		references: [deliverables.id]
	}),
}));

export const companiesRelations = relations(companies, ({one, many}) => ({
	usersInAuth_createdBy: one(usersInAuth, {
		fields: [companies.createdBy],
		references: [usersInAuth.id],
		relationName: "companies_createdBy_usersInAuth_id"
	}),
	usersInAuth_reviewedBy: one(usersInAuth, {
		fields: [companies.reviewedBy],
		references: [usersInAuth.id],
		relationName: "companies_reviewedBy_usersInAuth_id"
	}),
	companyMembers: many(companyMembers),
	companyInvites: many(companyInvites),
	jobPostings: many(jobPostings),
	candidateProfileViews: many(candidateProfileViews),
	shortlists: many(shortlists),
	candidateInvites: many(candidateInvites),
	applications: many(applications),
	candidateSearches: many(candidateSearches),
}));

export const companyMembersRelations = relations(companyMembers, ({one}) => ({
	company: one(companies, {
		fields: [companyMembers.companyId],
		references: [companies.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [companyMembers.userId],
		references: [usersInAuth.id]
	}),
}));

export const companyInvitesRelations = relations(companyInvites, ({one}) => ({
	usersInAuth_acceptedBy: one(usersInAuth, {
		fields: [companyInvites.acceptedBy],
		references: [usersInAuth.id],
		relationName: "companyInvites_acceptedBy_usersInAuth_id"
	}),
	company: one(companies, {
		fields: [companyInvites.companyId],
		references: [companies.id]
	}),
	usersInAuth_invitedBy: one(usersInAuth, {
		fields: [companyInvites.invitedBy],
		references: [usersInAuth.id],
		relationName: "companyInvites_invitedBy_usersInAuth_id"
	}),
}));

export const jobPostingsRelations = relations(jobPostings, ({one, many}) => ({
	company: one(companies, {
		fields: [jobPostings.companyId],
		references: [companies.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [jobPostings.createdBy],
		references: [usersInAuth.id]
	}),
	candidateInvites: many(candidateInvites),
	interviews: many(interviews),
	applications: many(applications),
	candidateSearches: many(candidateSearches),
}));

export const intakeQuestionsRelations = relations(intakeQuestions, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [intakeQuestions.askedBy],
		references: [usersInAuth.id]
	}),
	intake: one(intakes, {
		fields: [intakeQuestions.enrolmentId],
		references: [intakes.enrolmentId]
	}),
}));

export const candidateProfileViewsRelations = relations(candidateProfileViews, ({one}) => ({
	usersInAuth_candidateId: one(usersInAuth, {
		fields: [candidateProfileViews.candidateId],
		references: [usersInAuth.id],
		relationName: "candidateProfileViews_candidateId_usersInAuth_id"
	}),
	company: one(companies, {
		fields: [candidateProfileViews.companyId],
		references: [companies.id]
	}),
	usersInAuth_recruiterId: one(usersInAuth, {
		fields: [candidateProfileViews.recruiterId],
		references: [usersInAuth.id],
		relationName: "candidateProfileViews_recruiterId_usersInAuth_id"
	}),
}));

export const applicationEventsRelations = relations(applicationEvents, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [applicationEvents.actorId],
		references: [usersInAuth.id]
	}),
	application: one(applications, {
		fields: [applicationEvents.applicationId],
		references: [applications.id]
	}),
}));

export const applicationsRelations = relations(applications, ({one, many}) => ({
	applicationEvents: many(applicationEvents),
	usersInAuth: one(usersInAuth, {
		fields: [applications.candidateId],
		references: [usersInAuth.id]
	}),
	company: one(companies, {
		fields: [applications.companyId],
		references: [companies.id]
	}),
	cvVersion: one(cvVersions, {
		fields: [applications.cvVersionId],
		references: [cvVersions.id]
	}),
	interview: one(interviews, {
		fields: [applications.interviewId],
		references: [interviews.id]
	}),
	jobPosting: one(jobPostings, {
		fields: [applications.postingId],
		references: [jobPostings.id]
	}),
}));

export const shortlistsRelations = relations(shortlists, ({one, many}) => ({
	company: one(companies, {
		fields: [shortlists.companyId],
		references: [companies.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [shortlists.createdBy],
		references: [usersInAuth.id]
	}),
	shortlistCandidates: many(shortlistCandidates),
}));

export const candidateInvitesRelations = relations(candidateInvites, ({one}) => ({
	usersInAuth_candidateId: one(usersInAuth, {
		fields: [candidateInvites.candidateId],
		references: [usersInAuth.id],
		relationName: "candidateInvites_candidateId_usersInAuth_id"
	}),
	company: one(companies, {
		fields: [candidateInvites.companyId],
		references: [companies.id]
	}),
	jobPosting: one(jobPostings, {
		fields: [candidateInvites.postingId],
		references: [jobPostings.id]
	}),
	usersInAuth_recruiterId: one(usersInAuth, {
		fields: [candidateInvites.recruiterId],
		references: [usersInAuth.id],
		relationName: "candidateInvites_recruiterId_usersInAuth_id"
	}),
}));

export const interviewsRelations = relations(interviews, ({one, many}) => ({
	usersInAuth_candidateId: one(usersInAuth, {
		fields: [interviews.candidateId],
		references: [usersInAuth.id],
		relationName: "interviews_candidateId_usersInAuth_id"
	}),
	usersInAuth_integrityReviewedBy: one(usersInAuth, {
		fields: [interviews.integrityReviewedBy],
		references: [usersInAuth.id],
		relationName: "interviews_integrityReviewedBy_usersInAuth_id"
	}),
	job: one(jobs, {
		fields: [interviews.jobId],
		references: [jobs.id]
	}),
	jobPosting: one(jobPostings, {
		fields: [interviews.postingId],
		references: [jobPostings.id]
	}),
	applications: many(applications),
	interviewProctoringEvents: many(interviewProctoringEvents),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [notifications.userId],
		references: [usersInAuth.id]
	}),
}));

export const interviewProctoringEventsRelations = relations(interviewProctoringEvents, ({one}) => ({
	interview: one(interviews, {
		fields: [interviewProctoringEvents.interviewId],
		references: [interviews.id]
	}),
}));

export const candidateSearchesRelations = relations(candidateSearches, ({one, many}) => ({
	company: one(companies, {
		fields: [candidateSearches.companyId],
		references: [companies.id]
	}),
	jobPosting: one(jobPostings, {
		fields: [candidateSearches.postingId],
		references: [jobPostings.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [candidateSearches.recruiterId],
		references: [usersInAuth.id]
	}),
	candidateSearchResults: many(candidateSearchResults),
}));

export const candidateSearchRelations = relations(candidateSearch, ({one}) => ({
	candidate: one(candidates, {
		fields: [candidateSearch.userId],
		references: [candidates.userId]
	}),
}));

export const newsletterNotesRelations = relations(newsletterNotes, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [newsletterNotes.updatedBy],
		references: [usersInAuth.id]
	}),
}));

export const customerSourceVisitsRelations = relations(customerSourceVisits, ({one}) => ({
	customerSource: one(customerSources, {
		fields: [customerSourceVisits.sourceId],
		references: [customerSources.id]
	}),
}));

export const emailedJobsRelations = relations(emailedJobs, ({one}) => ({
	job: one(jobs, {
		fields: [emailedJobs.jobId],
		references: [jobs.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [emailedJobs.userId],
		references: [usersInAuth.id]
	}),
}));

export const emailPreferencesRelations = relations(emailPreferences, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [emailPreferences.userId],
		references: [usersInAuth.id]
	}),
}));

export const jobSavesRelations = relations(jobSaves, ({one}) => ({
	job: one(jobs, {
		fields: [jobSaves.jobId],
		references: [jobs.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [jobSaves.userId],
		references: [usersInAuth.id]
	}),
}));

export const shortlistCandidatesRelations = relations(shortlistCandidates, ({one}) => ({
	usersInAuth_addedBy: one(usersInAuth, {
		fields: [shortlistCandidates.addedBy],
		references: [usersInAuth.id],
		relationName: "shortlistCandidates_addedBy_usersInAuth_id"
	}),
	usersInAuth_candidateId: one(usersInAuth, {
		fields: [shortlistCandidates.candidateId],
		references: [usersInAuth.id],
		relationName: "shortlistCandidates_candidateId_usersInAuth_id"
	}),
	shortlist: one(shortlists, {
		fields: [shortlistCandidates.shortlistId],
		references: [shortlists.id]
	}),
}));

export const newsletterTipsRelations = relations(newsletterTips, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [newsletterTips.userId],
		references: [usersInAuth.id]
	}),
}));

export const candidateSearchResultsRelations = relations(candidateSearchResults, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [candidateSearchResults.candidateId],
		references: [usersInAuth.id]
	}),
	candidateSearch: one(candidateSearches, {
		fields: [candidateSearchResults.searchId],
		references: [candidateSearches.id]
	}),
}));

export const jobMatchesRelations = relations(jobMatches, ({one}) => ({
	job: one(jobs, {
		fields: [jobMatches.jobId],
		references: [jobs.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [jobMatches.userId],
		references: [usersInAuth.id]
	}),
}));

export const customerListRowsRelations = relations(customerListRows, ({one}) => ({
	enrolment: one(enrolments, {
		fields: [customerListRows.enrolmentId],
		references: [enrolments.id]
	}),
	customerList: one(customerLists, {
		fields: [customerListRows.listId],
		references: [customerLists.id]
	}),
}));