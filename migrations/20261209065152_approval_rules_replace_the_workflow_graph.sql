-- approval rules replace the workflow graph
--
-- approval_workflow.graph now holds an approval policy: an ordered list of rules ("when
-- <conditions>, these steps approve") plus default steps, shape { version: 2, rules, fallback }.
-- Rows still in the earlier canvas shape ({ nodes, edges }) stay readable: the app converts
-- them when it reads them and saves them back in the new shape.

alter table public.approval_workflow drop constraint approval_workflow_graph_check;
alter table public.approval_workflow add constraint approval_workflow_graph_check
  check (jsonb_typeof(graph) = 'object' and ((graph ? 'rules' and graph ? 'fallback') or (graph ? 'nodes' and graph ? 'edges')));

comment on column public.approval_workflow.graph is
  'Approval policy { version: 2, rules: [{ id, name, match, conditions, steps }], fallback: [steps] }. Legacy rows hold { nodes, edges } and are converted on read.';

-- New workspaces start with one default step: the changed SOP's owner approves.
-- (The approver argument is kept so create_organization's call is unchanged.)
create or replace function private.default_workflow_graph(approver text) returns jsonb
  language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'version', 2,
    'rules', jsonb_build_array(),
    'fallback', jsonb_build_array(
      jsonb_build_object('id', 'owner', 'label', 'SOP owner', 'mode', 'all', 'approvers', jsonb_build_array('owner:document'))))
$$;
