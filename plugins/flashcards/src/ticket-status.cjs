'use strict';

const manualTicketStatuses = {
  unread: 'Не смотрел',
  viewed: 'Прочитал',
  known: 'Знаю',
  review: 'Нужно повторить',
};

function isTicketViewed(item) {
  return item.manualStatus ? item.manualStatus !== 'unread' : Boolean(item.viewed);
}

function isTicketKnown(item) {
  return item.manualStatus ? item.manualStatus === 'known' : item.lastCheck?.result === 'complete';
}

module.exports = { manualTicketStatuses, isTicketViewed, isTicketKnown };
