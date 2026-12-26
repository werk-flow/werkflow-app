const POLICY = 'policy-default';
const POLICY_VERSION = 'policy-default-1';

/** One person's open Zeitkonto and the rule it counts by: work, call-outs and drives to and from the site in full, breaks not at all. */
export function openTimeAccountRows(account: {
  organizationId: string;
  recordId: string;
  accountId: string;
  openedOn: string;
}) {
  const organization_id = account.organizationId;
  return {
    time_accounts: [
      {
        id: account.accountId,
        organization_id,
        employee_record_id: account.recordId,
        opened_on: account.openedOn,
      },
    ],
    time_account_events: [
      {
        id: 'opening-balance',
        organization_id,
        account_id: account.accountId,
        employee_record_id: account.recordId,
        effective_date: account.openedOn,
        event_kind: 'opening_balance',
        minutes: 0,
      },
    ],
    time_account_policies: [{ id: POLICY, organization_id, is_default: true, retired_at: null }],
    time_account_policy_versions: [
      {
        id: POLICY_VERSION,
        organization_id,
        policy_id: POLICY,
        version: 1,
        effective_from: account.openedOn,
        night_window_start: null,
        night_window_end: null,
        vacation_treatment: 'paid',
        sickness_treatment: 'paid',
      },
    ],
    time_account_policy_credit_rules: [
      { activity_kind: 'work', credit_percentage: 100 },
      { activity_kind: 'callout', credit_percentage: 100 },
      ...['company_to_site', 'site_to_company'].map((travel_route) => ({
        activity_kind: 'travel',
        travel_route,
        travel_role: 'driver',
        credit_percentage: 100,
      })),
      { activity_kind: 'break', credit_percentage: 0 },
    ].map((rule) => ({ organization_id, policy_version_id: POLICY_VERSION, ...rule })),
  };
}
