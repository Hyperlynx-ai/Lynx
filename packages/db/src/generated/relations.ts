import { relations } from "drizzle-orm/relations";
import { usersInAuth, interviews, jobs, jobPostings, applications, companies, cvVersions, companyMembers, companyInvites, notifications, applicationEvents, interviewProctoringEvents, candidateMatchState, profiles, aiCalls, cvs, candidates, candidateSearch, lynxFacts, consents, jobSources, jobRuns, candidateProfileViews, shortlists, candidateInvites, candidateSearches, jobSaves, shortlistCandidates, candidateSearchResults, jobMatches } from "./schema";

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

export const usersInAuthRelations = relations(usersInAuth, ({many}) => ({
	interviews_candidateId: many(interviews, {
		relationName: "interviews_candidateId_usersInAuth_id"
	}),
	interviews_integrityReviewedBy: many(interviews, {
		relationName: "interviews_integrityReviewedBy_usersInAuth_id"
	}),
	applications: many(applications),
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
	notifications: many(notifications),
	applicationEvents: many(applicationEvents),
	candidateMatchStates: many(candidateMatchState),
	profiles: many(profiles),
	aiCalls: many(aiCalls),
	cvs: many(cvs),
	cvVersions: many(cvVersions),
	jobPostings: many(jobPostings),
	lynxFacts: many(lynxFacts),
	consents: many(consents),
	candidates: many(candidates),
	candidateProfileViews_candidateId: many(candidateProfileViews, {
		relationName: "candidateProfileViews_candidateId_usersInAuth_id"
	}),
	candidateProfileViews_recruiterId: many(candidateProfileViews, {
		relationName: "candidateProfileViews_recruiterId_usersInAuth_id"
	}),
	shortlists: many(shortlists),
	candidateInvites_candidateId: many(candidateInvites, {
		relationName: "candidateInvites_candidateId_usersInAuth_id"
	}),
	candidateInvites_recruiterId: many(candidateInvites, {
		relationName: "candidateInvites_recruiterId_usersInAuth_id"
	}),
	candidateSearches: many(candidateSearches),
	jobSaves: many(jobSaves),
	shortlistCandidates_addedBy: many(shortlistCandidates, {
		relationName: "shortlistCandidates_addedBy_usersInAuth_id"
	}),
	shortlistCandidates_candidateId: many(shortlistCandidates, {
		relationName: "shortlistCandidates_candidateId_usersInAuth_id"
	}),
	candidateSearchResults: many(candidateSearchResults),
	jobMatches: many(jobMatches),
}));

export const jobsRelations = relations(jobs, ({one, many}) => ({
	interviews: many(interviews),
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
	jobSaves: many(jobSaves),
	jobMatches: many(jobMatches),
}));

export const jobPostingsRelations = relations(jobPostings, ({one, many}) => ({
	interviews: many(interviews),
	applications: many(applications),
	company: one(companies, {
		fields: [jobPostings.companyId],
		references: [companies.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [jobPostings.createdBy],
		references: [usersInAuth.id]
	}),
	candidateInvites: many(candidateInvites),
	candidateSearches: many(candidateSearches),
}));

export const applicationsRelations = relations(applications, ({one, many}) => ({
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
	applicationEvents: many(applicationEvents),
}));

export const companiesRelations = relations(companies, ({one, many}) => ({
	applications: many(applications),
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
	candidateSearches: many(candidateSearches),
}));

export const cvVersionsRelations = relations(cvVersions, ({one, many}) => ({
	applications: many(applications),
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

export const notificationsRelations = relations(notifications, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [notifications.userId],
		references: [usersInAuth.id]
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

export const interviewProctoringEventsRelations = relations(interviewProctoringEvents, ({one}) => ({
	interview: one(interviews, {
		fields: [interviewProctoringEvents.interviewId],
		references: [interviews.id]
	}),
}));

export const candidateMatchStateRelations = relations(candidateMatchState, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [candidateMatchState.userId],
		references: [usersInAuth.id]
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

export const candidateSearchRelations = relations(candidateSearch, ({one}) => ({
	candidate: one(candidates, {
		fields: [candidateSearch.userId],
		references: [candidates.userId]
	}),
}));

export const candidatesRelations = relations(candidates, ({one, many}) => ({
	candidateSearches: many(candidateSearch),
	cvVersion: one(cvVersions, {
		fields: [candidates.matchingCvVersionId],
		references: [cvVersions.id]
	}),
	usersInAuth: one(usersInAuth, {
		fields: [candidates.userId],
		references: [usersInAuth.id]
	}),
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

export const consentsRelations = relations(consents, ({one}) => ({
	usersInAuth: one(usersInAuth, {
		fields: [consents.userId],
		references: [usersInAuth.id]
	}),
}));

export const jobSourcesRelations = relations(jobSources, ({many}) => ({
	jobs: many(jobs),
	jobRuns: many(jobRuns),
}));

export const jobRunsRelations = relations(jobRuns, ({one}) => ({
	jobSource: one(jobSources, {
		fields: [jobRuns.sourceId],
		references: [jobSources.id]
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