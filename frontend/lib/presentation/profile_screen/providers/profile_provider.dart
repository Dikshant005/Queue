import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/text_constants.dart';
import '../../auth_screens/providers/auth_provider.dart';

class ProfileState {
  final String name;
  final String email;
  final String phone;
  final String avatarInitial;

  const ProfileState({
    this.name = TextConstants.sampleUserName,
    this.email = TextConstants.sampleUserEmail,
    this.phone = TextConstants.sampleOtpPhone,
    this.avatarInitial = 'D',
  });
}

class ProfileNotifier extends Notifier<ProfileState> {
  @override
  ProfileState build() {
    final authState = ref.watch(authControllerProvider);
    final user = authState.user;
    if (user != null) {
      return ProfileState(
        name: user.fullName,
        email: user.phone,
        phone: user.phone,
        avatarInitial: user.initial,
      );
    }
    return const ProfileState();
  }
}

final profileProvider = NotifierProvider<ProfileNotifier, ProfileState>(
  ProfileNotifier.new,
);

