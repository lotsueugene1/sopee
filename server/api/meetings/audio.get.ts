/** Whether this deployment can transcribe meeting recordings (infra/aws.yaml's bucket and workflow are set up) */
export default defineEventHandler(async (event) => {
  await member(event, getQuery(event).orgId)
  return { available: recordingsConfigured() }
})
