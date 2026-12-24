pm.test('one event without contact data', () => {
  const body = pm.response.text();
  pm.expect(body).to.match(/^BEGIN:VCALENDAR/);
  pm.expect(body.match(/BEGIN:VEVENT/g)).to.have.length(1);
  pm.expect(body).to.not.match(/ATTENDEE|example\.com|@demo/);
});
