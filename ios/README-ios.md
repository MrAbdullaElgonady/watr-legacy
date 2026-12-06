# وتر للآيفون

مسار مستقل عن الأندرويد: مشروع SwiftUI/Xcode خاص بيه، بيشارك نفس التصميم والسلوك ونفس كود الواجهة (`ui/`)، لكن بمحرّك صوت أصلي (AVPlayer + MPNowPlayingInfoCenter) بدل محرّك أندرويد.

## البناء
- المشروع مش checked-in كـ`.xcodeproj`؛ بيتولّد بـ XcodeGen من `project.yml`:
  `brew install xcodegen && xcodegen generate && xcodebuild -project Watr.xcodeproj -scheme Watr -sdk iphoneos -configuration Release CODE_SIGNING_ALLOWED=NO`
- الورك-فلو `.github/workflows/ios.yml` بيعمل ده على `macos-latest` ويطلع IPA غير موقّع.

## اللي ناقص عشان يشتغل على جهاز حقيقي
1. حساب Apple Developer (٩٩ دولار/سنة) أو جهاز ماك فيه Xcode + Apple ID مجاني (Sideloadly/AltStore لإعادة التوقيع).
2. شهادة توقيع + provisioning profile للـbundle id `com.elgonady.watr` (أو حساب مجاني لمدة ٧ أيام).
3. iOS مابيسمحش لتطبيق يقرأ كل ملفات الجهاز زي أندرويد: المستخدم لازم يستورد الملفات من تطبيق «الملفات» إلى مجلد وتر (UIFileSharingEnabled + LSSupportsOpeningDocumentsInPlace)، أو من iTunes/Finder. ده قيد نظام مش نقص في التطبيق.
4. تشغيل الصوت في الخلفية محتاج Capability «Audio, AirPlay and Picture in Picture» (متظبّطة في Info.plist كـUIBackgroundModes).
5. الـIPA غير الموقّع لازم يتعمله re-sign (AltStore/Sideloadly) قبل التثبيت.
