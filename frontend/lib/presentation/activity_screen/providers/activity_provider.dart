import 'package:flutter_riverpod/flutter_riverpod.dart';

enum ActivityTab {
  upcoming,
  past;

  bool get isUpcoming => this == ActivityTab.upcoming;
  bool get isPast => this == ActivityTab.past;
}

class ActivityTabNotifier extends Notifier<ActivityTab> {
  @override
  ActivityTab build() => ActivityTab.upcoming;

  void selectTab(ActivityTab tab) {
    state = tab;
  }
}

final activityTabProvider =
    NotifierProvider<ActivityTabNotifier, ActivityTab>(
  ActivityTabNotifier.new,
);
