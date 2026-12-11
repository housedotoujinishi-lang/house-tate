/** Read-only result of the completed isolated production verification. */
function p03SpeedLastVerification20261025(){
  const state=JSON.parse(PropertiesService.getDocumentProperties().getProperty('P03_SPEED_TEST_20261025')||'{}');
  const result={finished:state.finished,timings:state.timings,checks:state.checks};
  Logger.log(JSON.stringify(result));return result;
}
